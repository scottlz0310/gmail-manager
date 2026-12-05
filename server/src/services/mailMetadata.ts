import type { gmail_v1 } from "googleapis";
import type { MailMetadata, MailMetadataResponse } from "../../../shared/mailApi";
import {
  createPacer,
  httpStatusOf,
  mapWithConcurrency,
  type Pacer,
  withRetry,
} from "./gmailApiCall";

const METADATA_HEADERS = ["From", "Subject"];
// 2026-12 の実測: 40 件/秒は 5 分（12,002 件）続けても制限なし。50・60 件/秒は約 90 秒で 403 "Quota exceeded"。
// 上限は回数の単純な分単位の枠ではなく、溜めた余裕を消費する方式とみられ、短時間だけでは安全な速度を判断できない
const METADATA_PER_SECOND = 40;
// 1 件約 340ms のため、上記の速度に必要な並列数（約 14）より余裕を持たせた上限
const METADATA_CONCURRENCY = 40;
// クォータはユーザー単位のため、同時に来たリクエストでも速度を共有する
const metadataPacer = createPacer(METADATA_PER_SECOND);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

// Gmail API の snippet は HTML エスケープ済みのため、正規表現の照合と表示の前に戻す
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] === "#") {
      const codePoint =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
  });
}

// id・internalDate・snippet は実 Gmail の 1000 件で欠落 0 件。欠落は API 契約の変化として失敗させ、黙って補わない
export function toMailMetadata(message: gmail_v1.Schema$Message): MailMetadata {
  const { id, internalDate, snippet } = message;
  if (!id || internalDate == null || snippet == null) {
    const missing = [
      !id && "id",
      internalDate == null && "internalDate",
      snippet == null && "snippet",
    ];
    throw new Error(
      `Gmail API の応答に必須項目がありません: ${missing.filter(Boolean).join(", ")} (id=${id ?? "不明"})`
    );
  }

  // From / Subject は RFC 5322 上省略できるため、ヘッダーが無いことは失敗ではなく空として扱う
  const headers = message.payload?.headers ?? [];
  const header = (name: string) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";

  return {
    id,
    from: header("From"),
    subject: header("Subject"),
    receivedAt: new Date(Number(internalDate)).toISOString(),
    snippet: decodeHtmlEntities(snippet),
  };
}

// 呼び出し元の切断、または 1 件の失敗で、以降は新しい Gmail 呼び出し・リトライを始めない
export async function fetchMailMetadata(
  gmail: gmail_v1.Gmail,
  ids: string[],
  signal?: AbortSignal,
  pace: Pacer = metadataPacer
): Promise<MailMetadataResponse> {
  const fetchOne = async (id: string, itemSignal: AbortSignal) => {
    try {
      const res = await withRetry(
        async () => {
          await pace();
          // 速度調整で待っている間に切断・失敗していたら、Gmail を呼ばない
          itemSignal.throwIfAborted();
          return gmail.users.messages.get(
            { userId: "me", id, format: "metadata", metadataHeaders: METADATA_HEADERS },
            { signal: itemSignal }
          );
        },
        { signal: itemSignal }
      );
      return { id, mail: toMailMetadata(res.data) };
    } catch (err) {
      // 検索後に完全削除されたメールは 404 になる。スキャン全体を止めずに件数として返す
      if (httpStatusOf(err) === 404) return { id, mail: null };
      throw err;
    }
  };
  const results = await mapWithConcurrency(ids, METADATA_CONCURRENCY, fetchOne, signal);

  return {
    mails: results.flatMap((r) => (r.mail ? [r.mail] : [])),
    notFound: results.flatMap((r) => (r.mail ? [] : [r.id])),
  };
}

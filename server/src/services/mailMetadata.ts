import type { gmail_v1 } from "googleapis";
import type { MailMetadata, MailMetadataResponse } from "../../../shared/mailApi";
import { httpStatusOf, mapWithConcurrency, withRetry } from "./gmailApiCall";

const METADATA_HEADERS = ["From", "Subject"];
// 1 件約 340ms で、速度は並列数に比例する（2026-12 の実測: 並列 40 で約 84 件/秒、並列 60・3,000 件でも制限エラー 0 件）。
// 公式のユーザー単位上限（6,000 units/分、messages.get は 20 units）より速いが、制限された場合は withRetry が再試行する
const METADATA_CONCURRENCY = 40;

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

// signal は呼び出し元の切断で中断され、以降は新しい Gmail 呼び出し・リトライを始めない
export async function fetchMailMetadata(
  gmail: gmail_v1.Gmail,
  ids: string[],
  signal?: AbortSignal
): Promise<MailMetadataResponse> {
  const fetchOne = async (id: string) => {
    try {
      const res = await withRetry(
        () =>
          gmail.users.messages.get(
            { userId: "me", id, format: "metadata", metadataHeaders: METADATA_HEADERS },
            { signal }
          ),
        { signal }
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

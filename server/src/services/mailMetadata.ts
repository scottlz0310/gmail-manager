import type { gmail_v1 } from "googleapis";
import type { MailMetadata, MailMetadataResponse } from "../../../shared/mailApi";
import { httpStatusOf, mapWithConcurrency, withRetry } from "./gmailApiCall";

const METADATA_HEADERS = ["From", "Subject"];
// messages.get は 5 quota units/件。ユーザー単位の上限（250 units/秒）を超えにくい並列数に抑える
const METADATA_CONCURRENCY = 5;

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

export function toMailMetadata(message: gmail_v1.Schema$Message): MailMetadata {
  if (!message.id) throw new Error("Gmail API の応答に message id がありません");
  const headers = message.payload?.headers ?? [];
  const header = (name: string) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";

  return {
    id: message.id,
    threadId: message.threadId ?? null,
    from: header("From"),
    subject: header("Subject"),
    receivedAt: message.internalDate ? new Date(Number(message.internalDate)).toISOString() : null,
    snippet: decodeHtmlEntities(message.snippet ?? ""),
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

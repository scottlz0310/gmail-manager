import type { MailMetadata } from "../../../shared/mailApi";

export type MailField = "from" | "subject" | "snippet";

export const MAIL_FIELD_LABELS: Record<MailField, string> = {
  from: "送信元",
  subject: "件名",
  snippet: "本文スニペット",
};

export interface RegexFilter {
  pattern: string;
  ignoreCase: boolean;
  fields: MailField[];
}

export const DEFAULT_REGEX_FILTER: RegexFilter = {
  pattern: "",
  ignoreCase: true,
  fields: ["from", "subject", "snippet"],
};

export type CompiledFilter =
  | { status: "inactive" }
  | { status: "invalid"; error: string }
  | { status: "active"; regex: RegExp; fields: MailField[] };

export function compileFilter(filter: RegexFilter): CompiledFilter {
  if (filter.pattern === "") return { status: "inactive" };
  if (filter.fields.length === 0) {
    return { status: "invalid", error: "照合対象の項目を 1 つ以上選択してください" };
  }
  try {
    // g / y フラグは test() が lastIndex を持ち越して照合結果が変わるため付けない
    const regex = new RegExp(filter.pattern, filter.ignoreCase ? "iu" : "u");
    return { status: "active", regex, fields: filter.fields };
  } catch (err) {
    return {
      status: "invalid",
      error: `正規表現が不正です: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function matchesFilter(
  mail: MailMetadata,
  filter: Extract<CompiledFilter, { status: "active" }>
): boolean {
  return filter.fields.some((field) => filter.regex.test(mail[field]));
}

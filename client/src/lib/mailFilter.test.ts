import { describe, expect, it } from "vitest";
import type { MailMetadata } from "../../../shared/mailApi";
import { compileFilter, DEFAULT_REGEX_FILTER, type MailField, matchesFilter } from "./mailFilter";

const mail = (overrides: Partial<MailMetadata> = {}): MailMetadata => ({
  id: "m1",
  from: "Billing <billing@example.com>",
  subject: "【請求書】No.2024-001 のご案内",
  receivedAt: "2026-11-01T00:00:00.000Z",
  snippet: "Invoice for December. Total ¥1,000 📧",
  ...overrides,
});

describe("compileFilter", () => {
  it("空のパターンは inactive", () => {
    expect(compileFilter(DEFAULT_REGEX_FILTER)).toEqual({ status: "inactive" });
  });

  it.each([
    ["閉じていない括弧", "(請求書"],
    ["不正な量指定子", "*abc"],
    ["u フラグで不正なエスケープ", "\\q"],
  ])("%s → invalid（例外を投げない）", (_label, pattern) => {
    const result = compileFilter({ ...DEFAULT_REGEX_FILTER, pattern });
    expect(result.status).toBe("invalid");
    if (result.status === "invalid") expect(result.error).toMatch(/^正規表現が不正です: /);
  });

  it("照合対象の項目が空なら invalid", () => {
    const result = compileFilter({ ...DEFAULT_REGEX_FILTER, pattern: "a", fields: [] });
    expect(result).toEqual({ status: "invalid", error: expect.stringContaining("1 つ以上") });
  });

  it.each([
    [true, "iu"],
    [false, "u"],
  ])("ignoreCase=%s → flags=%s（g を付けない）", (ignoreCase, flags) => {
    const result = compileFilter({ ...DEFAULT_REGEX_FILTER, pattern: "a", ignoreCase });
    expect(result.status === "active" && result.regex.flags).toBe(flags);
  });
});

describe("matchesFilter", () => {
  const active = (pattern: string, ignoreCase = true, fields?: MailField[]) => {
    const result = compileFilter({
      pattern,
      ignoreCase,
      fields: fields ?? DEFAULT_REGEX_FILTER.fields,
    });
    if (result.status !== "active") throw new Error(`active ではない: ${pattern}`);
    return result;
  };

  it.each<[string, string, boolean, MailField[] | undefined, boolean]>([
    ["連番の書式", "No\\.\\d{4}-\\d{3}", true, undefined, true],
    ["選択肢", "(請求書|領収書)", true, undefined, true],
    ["大文字小文字を無視", "INVOICE", true, undefined, true],
    ["大文字小文字を区別", "INVOICE", false, undefined, false],
    ["送信元ドメイン", "@example\\.com>$", true, ["from"], true],
    ["対象外の項目には一致しない", "請求書", true, ["from", "snippet"], false],
    ["サロゲートペアを 1 文字として扱う", "¥[\\d,]+ .$", true, ["snippet"], true],
  ])("%s", (_label, pattern, ignoreCase, fields, expected) => {
    expect(matchesFilter(mail(), active(pattern, ignoreCase, fields))).toBe(expected);
  });

  it("同じ正規表現で繰り返し照合しても結果が変わらない", () => {
    const filter = active("example");
    const results = Array.from({ length: 3 }, () => matchesFilter(mail(), filter));
    expect(results).toEqual([true, true, true]);
  });
});

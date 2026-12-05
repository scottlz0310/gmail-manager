import { describe, expect, it } from "bun:test";
import { buildQuery } from "./GmailService";

// ─── buildQuery ───────────────────────────────────────────────────────────────

describe("buildQuery", () => {
  it("空のクエリは空文字列を返す", () => {
    expect(buildQuery({})).toBe("");
  });

  it("category のみ", () => {
    expect(buildQuery({ category: "promotions" })).toBe("category:promotions");
    expect(buildQuery({ category: "social" })).toBe("category:social");
    expect(buildQuery({ category: "updates" })).toBe("category:updates");
  });

  it("olderThanDays のみ", () => {
    expect(buildQuery({ olderThanDays: 30 })).toBe("older_than:30d");
    expect(buildQuery({ olderThanDays: 0 })).toBe("older_than:0d");
  });

  it("isUnread: true → is:unread", () => {
    expect(buildQuery({ isUnread: true })).toBe("is:unread");
  });

  it("isUnread: false → is:read", () => {
    expect(buildQuery({ isUnread: false })).toBe("is:read");
  });

  it("label のみ", () => {
    expect(buildQuery({ label: "work" })).toBe("label:work");
  });

  it("複数フィールドの組み合わせ", () => {
    expect(
      buildQuery({
        category: "promotions",
        olderThanDays: 30,
        isUnread: false,
        label: "test",
      })
    ).toBe("category:promotions older_than:30d is:read label:test");
  });

  it("isUnread が undefined のとき読既読フィルタを含まない", () => {
    const q = buildQuery({ category: "social" });
    expect(q).not.toContain("is:unread");
    expect(q).not.toContain("is:read");
  });
});

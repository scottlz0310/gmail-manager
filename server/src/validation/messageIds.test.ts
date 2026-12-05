import { describe, expect, it } from "bun:test";
import { parseMessageIds } from "./messageIds";

describe("parseMessageIds", () => {
  it.each([
    ["配列でない", "abc", "配列"],
    ["undefined", undefined, "配列"],
    ["空配列", [], "空"],
    ["上限超過", ["a", "b", "c"], "2 件以下"],
    ["文字列以外を含む", ["abc", 1], "不正"],
    ["記号を含む", ["abc", "../x"], "不正"],
    ["空文字列を含む", [""], "不正"],
  ])("%s → エラー", (_label, value, message) => {
    const result = parseMessageIds(value, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });

  it("英数字の ID 配列はそのまま返す", () => {
    expect(parseMessageIds(["18c2f0a1b2", "ABC9"], 2)).toEqual({
      ok: true,
      ids: ["18c2f0a1b2", "ABC9"],
    });
  });

  it("上限を省略すると件数を制限しない", () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `id${i}`);
    expect(parseMessageIds(ids)).toEqual({ ok: true, ids });
  });
});

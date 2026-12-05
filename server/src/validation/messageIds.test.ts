import { describe, expect, it } from "bun:test";
import { parseIdsRequest } from "./messageIds";

describe("parseIdsRequest", () => {
  it.each([
    ["本文が配列", ["abc"], "オブジェクト"],
    ["本文が null", null, "オブジェクト"],
    ["旧形式の query のみ", { query: { category: "promotions" } }, "ids 以外のキー"],
    ["query と ids の混在", { ids: ["abc"], query: {} }, "指定できません: query"],
    ["ids が配列でない", { ids: "abc" }, "配列"],
    ["ids がない", {}, "配列"],
    ["空配列", { ids: [] }, "空"],
    ["上限超過", { ids: ["a", "b", "c"] }, "2 件以下"],
    ["文字列以外を含む", { ids: ["abc", 1] }, "不正"],
    ["記号を含む", { ids: ["abc", "../x"] }, "不正"],
    ["空文字列を含む", { ids: [""] }, "不正"],
  ])("%s → エラー", (_label, body, message) => {
    const result = parseIdsRequest(body, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });

  it("英数字の ID 配列はそのまま返す", () => {
    expect(parseIdsRequest({ ids: ["18c2f0a1b2", "ABC9"] }, 2)).toEqual({
      ok: true,
      ids: ["18c2f0a1b2", "ABC9"],
    });
  });

  it("上限を省略すると件数を制限しない", () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `id${i}`);
    expect(parseIdsRequest({ ids })).toEqual({ ok: true, ids });
  });
});

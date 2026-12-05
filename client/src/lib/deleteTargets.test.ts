import { describe, expect, it } from "vitest";
import type { MailMetadata } from "../../../shared/mailApi";
import { resolveDeleteTargets, type ScanStatus } from "./deleteTargets";
import { type CompiledFilter, compileFilter, DEFAULT_REGEX_FILTER } from "./mailFilter";

const mail = (id: string): MailMetadata => ({
  id,
  from: "",
  subject: "",
  receivedAt: "2026-11-01T00:00:00.000Z",
  snippet: "",
});

const inactive = compileFilter(DEFAULT_REGEX_FILTER);
const active = compileFilter({ ...DEFAULT_REGEX_FILTER, pattern: "x" });
const invalid = compileFilter({ ...DEFAULT_REGEX_FILTER, pattern: "(" });
const allIds = ["a", "b", "c"];

describe("resolveDeleteTargets", () => {
  it.each<[string, CompiledFilter, ScanStatus]>([
    ["取得前", inactive, "idle"],
    ["取得中", inactive, "scanning"],
    ["取得失敗", inactive, "error"],
  ])("正規表現なし（%s）→ 検索結果の全 ID", (_label, filter, scanStatus) => {
    expect(resolveDeleteTargets({ allIds, filter, scanStatus, scanned: 0, mails: [] })).toEqual({
      ok: true,
      ids: allIds,
      scope: "all",
    });
  });

  it.each<[string, CompiledFilter, ScanStatus, string]>([
    ["正規表現が不正", invalid, "done", "正規表現が不正です"],
    ["取得前", active, "idle", "取得が終わるまで"],
    ["取得中", active, "scanning", "取得が終わるまで"],
    ["取得失敗", active, "error", "取得に失敗"],
  ])("%s → 削除不可", (_label, filter, scanStatus, reason) => {
    const result = resolveDeleteTargets({
      allIds,
      filter,
      scanStatus,
      scanned: 3,
      mails: [mail("a")],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reason);
  });

  it("検索結果が 0 件なら削除不可", () => {
    expect(
      resolveDeleteTargets({
        allIds: [],
        filter: inactive,
        scanStatus: "idle",
        scanned: 0,
        mails: [],
      }).ok
    ).toBe(false);
  });

  it("一致 0 件なら削除不可", () => {
    const result = resolveDeleteTargets({
      allIds,
      filter: active,
      scanStatus: "done",
      scanned: 3,
      mails: [],
    });
    expect(result).toEqual({ ok: false, reason: "正規表現に一致するメールがありません" });
  });

  it.each<[ScanStatus, number, boolean]>([
    ["done", 3, false],
    ["cancelled", 2, true],
  ])("取得 %s（%i 件）→ 一致した ID だけ（partial=%s）", (scanStatus, scanned, partial) => {
    expect(
      resolveDeleteTargets({
        allIds,
        filter: active,
        scanStatus,
        scanned,
        mails: [mail("a"), mail("c")],
      })
    ).toEqual({ ok: true, ids: ["a", "c"], scope: "matched", scanned, partial });
  });
});

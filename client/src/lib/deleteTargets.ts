import type { MailMetadata } from "../../../shared/mailApi";
import type { CompiledFilter } from "./mailFilter";

export type ScanStatus = "idle" | "scanning" | "done" | "cancelled" | "error";

export type DeleteTargets =
  | { ok: true; ids: string[]; scope: "all" }
  | { ok: true; ids: string[]; scope: "matched"; scanned: number; partial: boolean }
  | { ok: false; reason: string };

interface Input {
  allIds: readonly string[];
  filter: CompiledFilter;
  scanStatus: ScanStatus;
  scanned: number;
  // filter が active のときは一致したメールのみ
  mails: readonly MailMetadata[];
}

// 削除対象は確認画面に表示する ID 群そのもの。正規表現の絞り込み中は一致したメールだけに限定する
export function resolveDeleteTargets({
  allIds,
  filter,
  scanStatus,
  scanned,
  mails,
}: Input): DeleteTargets {
  if (allIds.length === 0) return { ok: false, reason: "削除対象のメールがありません" };
  if (filter.status === "inactive") return { ok: true, ids: [...allIds], scope: "all" };
  if (filter.status === "invalid") return { ok: false, reason: filter.error };

  if (scanStatus === "idle" || scanStatus === "scanning") {
    return { ok: false, reason: "メール情報の取得が終わるまで削除できません" };
  }
  if (scanStatus === "error") {
    return { ok: false, reason: "メール情報の取得に失敗したため削除できません" };
  }
  if (mails.length === 0) return { ok: false, reason: "正規表現に一致するメールがありません" };
  return {
    ok: true,
    ids: mails.map((m) => m.id),
    scope: "matched",
    scanned,
    partial: scanned < allIds.length,
  };
}

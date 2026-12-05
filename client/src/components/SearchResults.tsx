import { useDeferredValue, useMemo, useState } from "react";
import { useMetadataScan } from "../hooks/useMetadataScan";
import { type DeleteTargets, resolveDeleteTargets } from "../lib/deleteTargets";
import { compileFilter, matchesFilter, type RegexFilter } from "../lib/mailFilter";
import DeleteConfirmPanel from "./DeleteConfirmPanel";
import MailList from "./MailList";
import RegexFilterFields from "./RegexFilterFields";

interface Props {
  ids: readonly string[];
  initialFilter: RegexFilter;
  email: string;
  onDelete: (ids: string[]) => Promise<void>;
  onBack: (filter: RegexFilter) => void;
}

const secondaryButton =
  "py-2 px-4 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors";

export default function SearchResults({ ids, initialFilter, email, onDelete, onBack }: Props) {
  const [filter, setFilter] = useState(initialFilter);
  // 確認画面では表示時点の対象とパターンを固定する
  const [confirm, setConfirm] = useState<{
    targets: Extract<DeleteTargets, { ok: true }>;
    pattern: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const scan = useMetadataScan(ids, compileFilter(initialFilter).status === "active");

  // 大量件数での再照合中も入力が固まらないよう、照合は遅延した値で行う
  const deferredFilter = useDeferredValue(filter);
  const compiled = useMemo(() => compileFilter(deferredFilter), [deferredFilter]);
  const shownMails = useMemo(
    () =>
      compiled.status === "active"
        ? scan.mails.filter((m) => matchesFilter(m, compiled))
        : compiled.status === "invalid"
          ? []
          : scan.mails,
    [compiled, scan.mails]
  );
  const targets = resolveDeleteTargets({
    allIds: ids,
    filter: compiled,
    scanStatus: scan.status,
    scanned: scan.scanned,
    mails: shownMails,
  });
  const liveCompiled = compileFilter(filter);
  const settled = filter === deferredFilter;
  const total = ids.length;

  const handleConfirm = async () => {
    if (!confirm) return;
    setDeleting(true);
    try {
      await onDelete(confirm.targets.ids);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 flex flex-col gap-4">
      <p className="text-gray-700 dark:text-gray-200">
        <span className="font-semibold text-xl text-gray-900 dark:text-gray-100">{total}</span>{" "}
        件が検索条件に一致しました。
      </p>

      {total > 0 && (
        <RegexFilterFields
          value={filter}
          onChange={setFilter}
          error={liveCompiled.status === "invalid" ? liveCompiled.error : undefined}
          disabled={confirm !== null}
        />
      )}

      {total > 0 && <ScanStatusLine scan={scan} total={total} locked={confirm !== null} />}

      {compiled.status === "active" && scan.status !== "idle" && (
        <p className="text-sm text-gray-700 dark:text-gray-200" aria-live="polite">
          正規表現に一致: <span className="font-semibold">{shownMails.length}</span> 件（取得済み{" "}
          {scan.scanned} 件中）
        </p>
      )}

      {confirm ? (
        <DeleteConfirmPanel
          targets={confirm.targets}
          total={total}
          pattern={confirm.pattern}
          deleting={deleting}
          onConfirm={handleConfirm}
          onCancel={() => setConfirm(null)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => onBack(filter)} className={secondaryButton}>
            検索条件に戻る
          </button>
          {!settled ? null : targets.ok ? (
            <button
              type="button"
              onClick={() => setConfirm({ targets, pattern: deferredFilter.pattern })}
              className="ml-auto py-2 px-4 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
            >
              削除へ進む（{targets.ids.length} 件）
            </button>
          ) : (
            <p className="ml-auto text-sm text-gray-400 dark:text-gray-500">{targets.reason}</p>
          )}
        </div>
      )}

      <MailList mails={shownMails} email={email} />
    </div>
  );
}

function ScanStatusLine({
  scan,
  total,
  locked,
}: {
  scan: ReturnType<typeof useMetadataScan>;
  total: number;
  locked: boolean;
}) {
  const button = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      disabled={locked}
      className={`${secondaryButton} text-sm py-1 px-3 disabled:opacity-50`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-2 text-sm text-gray-600 dark:text-gray-300">
      {scan.status === "idle" && (
        <div className="flex items-center gap-3">
          <span>
            送信元・件名・スニペットを取得すると一覧の閲覧と正規表現での絞り込みができます。
          </span>
          {button("一覧を表示", scan.start)}
        </div>
      )}
      {scan.status === "scanning" && (
        <>
          <div className="flex items-center gap-3">
            <span aria-live="polite">
              {scan.waitSeconds > 0
                ? `Gmail の利用上限に達したため待機中（残り ${scan.waitSeconds} 秒）… ${scan.scanned} / ${total} 件`
                : `メール情報を取得中… ${scan.scanned} / ${total} 件`}
            </span>
            {button("中断", scan.cancel)}
          </div>
          <progress value={scan.scanned} max={total} className="w-full" />
        </>
      )}
      {scan.status === "cancelled" && (
        <div className="flex items-center gap-3">
          <span>
            取得を中断しました（{scan.scanned} / {total} 件を取得済み）。
          </span>
          {button("最初から取得し直す", scan.start)}
        </div>
      )}
      {scan.status === "error" && (
        <div className="flex items-center gap-3">
          <span role="alert" className="text-red-600 dark:text-red-400">
            メール情報の取得に失敗しました（{scan.scanned} / {total} 件を取得済み）: {scan.error}
          </span>
          {button("続きから再開", scan.resume)}
          {button("最初から取得し直す", scan.start)}
        </div>
      )}
      {scan.notFound > 0 && (
        <span>取得できなかった {scan.notFound} 件（削除済みなど）は一覧に含まれません。</span>
      )}
    </div>
  );
}

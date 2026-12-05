import type { DeleteTargets } from "../lib/deleteTargets";

interface Props {
  targets: Extract<DeleteTargets, { ok: true }>;
  total: number;
  pattern: string;
  deleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DeleteConfirmPanel({
  targets,
  total,
  pattern,
  deleting,
  onConfirm,
  onCancel,
}: Props) {
  const count = targets.ids.length;

  return (
    <section
      aria-label="削除の確認"
      className="flex flex-col gap-3 p-4 border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/30 rounded-lg"
    >
      <p className="text-sm text-gray-800 dark:text-gray-100">
        {targets.scope === "all" ? (
          <>検索条件に一致した {count} 件をすべて削除します。</>
        ) : (
          <>
            正規表現 <code className="font-mono break-all">{pattern}</code> に一致した {count}{" "}
            件だけを削除します。
            {targets.partial && (
              <>
                （中断したため、確認済みの {targets.scanned} / {total} 件の範囲です）
              </>
            )}
          </>
        )}
      </p>
      <p className="text-sm font-medium text-red-700 dark:text-red-300">
        ゴミ箱を経由せず完全に削除され、元に戻せません。
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={deleting}
          className="flex-1 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          戻る
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={deleting}
          className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium transition-colors"
        >
          {count} 件を完全に削除
        </button>
      </div>
    </section>
  );
}

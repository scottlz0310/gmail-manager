import { type MailMetadataResponse, METADATA_BATCH_MAX } from "../../../shared/mailApi";
import { ApiError } from "../api/mailApi";

export type FetchMetadataBatch = (
  ids: string[],
  signal: AbortSignal
) => Promise<MailMetadataResponse>;

// 待機しても回復しない場合は、利用者が再開を選べるようエラーで止める
const MAX_QUOTA_WAITS = 3;

interface ScanOptions {
  // この位置から取得する（途中再開用。METADATA_BATCH_MAX の倍数）
  from?: number;
  // クォータ超過で待機中の残り秒数を 1 秒ごとに通知し、待機が終わると 0 を通知する
  onWait?: (remainingSeconds: number) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// 中断時は残りのバッチを取得せずに終了する（例外にはしない）
export async function scanMetadata(
  ids: readonly string[],
  fetchBatch: FetchMetadataBatch,
  signal: AbortSignal,
  onBatch: (result: MailMetadataResponse, scanned: number) => void,
  { from = 0, onWait = () => {}, sleep = defaultSleep }: ScanOptions = {}
): Promise<void> {
  for (let start = from; start < ids.length; start += METADATA_BATCH_MAX) {
    const batch = ids.slice(start, start + METADATA_BATCH_MAX);
    for (let waits = 0; ; waits++) {
      if (signal.aborted) return;
      let result: MailMetadataResponse;
      try {
        result = await fetchBatch(batch, signal);
      } catch (err) {
        const seconds = err instanceof ApiError ? err.retryAfterSeconds : undefined;
        if (seconds === undefined || waits === MAX_QUOTA_WAITS) throw err;
        for (let remaining = seconds; remaining > 0; remaining--) {
          onWait(remaining);
          await sleep(1000);
          if (signal.aborted) return;
        }
        onWait(0);
        continue;
      }
      if (signal.aborted) return;
      onBatch(result, start + batch.length);
      break;
    }
  }
}

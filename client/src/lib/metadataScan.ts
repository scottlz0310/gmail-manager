import { type MailMetadataResponse, METADATA_BATCH_MAX } from "../../../shared/mailApi";

export type FetchMetadataBatch = (
  ids: string[],
  signal: AbortSignal
) => Promise<MailMetadataResponse>;

// 中断時は残りのバッチを取得せずに終了する（例外にはしない）
export async function scanMetadata(
  ids: readonly string[],
  fetchBatch: FetchMetadataBatch,
  signal: AbortSignal,
  onBatch: (result: MailMetadataResponse, scanned: number) => void
): Promise<void> {
  for (let start = 0; start < ids.length; start += METADATA_BATCH_MAX) {
    if (signal.aborted) return;
    const batch = ids.slice(start, start + METADATA_BATCH_MAX);
    const result = await fetchBatch(batch, signal);
    if (signal.aborted) return;
    onBatch(result, start + batch.length);
  }
}

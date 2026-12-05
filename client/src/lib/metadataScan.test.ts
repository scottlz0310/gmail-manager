import { describe, expect, it, vi } from "vitest";
import { METADATA_BATCH_MAX } from "../../../shared/mailApi";
import { type FetchMetadataBatch, scanMetadata } from "./metadataScan";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

const echoBatch: FetchMetadataBatch = async (batch) => ({
  mails: batch.map((id) => ({
    id,
    from: "",
    subject: "",
    receivedAt: "2026-11-01T00:00:00.000Z",
    snippet: "",
  })),
  notFound: [],
});

describe("scanMetadata", () => {
  it.each([
    [0, []],
    [1, [1]],
    [METADATA_BATCH_MAX, [METADATA_BATCH_MAX]],
    [
      METADATA_BATCH_MAX * 2 + 5,
      [METADATA_BATCH_MAX, METADATA_BATCH_MAX * 2, METADATA_BATCH_MAX * 2 + 5],
    ],
  ])("%i 件 → 上限ごとに分割して取得し、累計件数を通知する", async (count, expected) => {
    const fetchBatch = vi.fn(echoBatch);
    const progress: number[] = [];

    await scanMetadata(ids(count), fetchBatch, new AbortController().signal, (_r, scanned) =>
      progress.push(scanned)
    );

    expect(progress).toEqual(expected);
    for (const [batch] of fetchBatch.mock.calls) {
      expect(batch.length).toBeLessThanOrEqual(METADATA_BATCH_MAX);
    }
  });

  it("中断後は残りのバッチを取得せず結果も通知しない", async () => {
    const controller = new AbortController();
    const onBatch = vi.fn();
    const fetchBatch = vi.fn<FetchMetadataBatch>(async (batch) => {
      controller.abort();
      return echoBatch(batch, controller.signal);
    });

    await scanMetadata(ids(METADATA_BATCH_MAX * 3), fetchBatch, controller.signal, onBatch);

    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(onBatch).not.toHaveBeenCalled();
  });

  it("取得エラーは呼び出し元へ伝える", async () => {
    const fetchBatch: FetchMetadataBatch = async () => {
      throw new Error("HTTP 500");
    };
    await expect(
      scanMetadata(ids(3), fetchBatch, new AbortController().signal, vi.fn())
    ).rejects.toThrow("HTTP 500");
  });
});

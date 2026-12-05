import { describe, expect, it, vi } from "vitest";
import { METADATA_BATCH_MAX } from "../../../shared/mailApi";
import { ApiError } from "../api/mailApi";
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

  const quotaError = () => new ApiError("Quota exceeded", 429, 3);
  const noSleep = async () => {};

  it("from から取得し、累計件数は全体での位置で通知する", async () => {
    const fetchBatch = vi.fn(echoBatch);
    const progress: number[] = [];

    await scanMetadata(
      ids(METADATA_BATCH_MAX * 2 + 5),
      fetchBatch,
      new AbortController().signal,
      (_r, scanned) => progress.push(scanned),
      { from: METADATA_BATCH_MAX }
    );

    expect(fetchBatch.mock.calls[0][0][0]).toBe(`id${METADATA_BATCH_MAX}`);
    expect(progress).toEqual([METADATA_BATCH_MAX * 2, METADATA_BATCH_MAX * 2 + 5]);
  });

  it("クォータ超過は残り秒数を通知しながら待ち、同じバッチを取得し直す", async () => {
    let calls = 0;
    const fetchBatch = vi.fn<FetchMetadataBatch>(async (batch, signal) => {
      if (++calls === 1) throw quotaError();
      return echoBatch(batch, signal);
    });
    const onWait = vi.fn();
    const sleep = vi.fn(noSleep);
    const progress: number[] = [];

    await scanMetadata(
      ids(3),
      fetchBatch,
      new AbortController().signal,
      (_r, scanned) => progress.push(scanned),
      { onWait, sleep }
    );

    expect(onWait.mock.calls.map(([s]) => s)).toEqual([3, 2, 1, 0]);
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(fetchBatch.mock.calls.map(([batch]) => batch)).toEqual([ids(3), ids(3)]);
    expect(progress).toEqual([3]);
  });

  it("待機して取得し直しても 3 回続けてクォータ超過ならエラーにする", async () => {
    const fetchBatch = vi.fn<FetchMetadataBatch>(async () => {
      throw quotaError();
    });

    await expect(
      scanMetadata(ids(3), fetchBatch, new AbortController().signal, vi.fn(), { sleep: noSleep })
    ).rejects.toThrow("Quota exceeded");
    expect(fetchBatch).toHaveBeenCalledTimes(4);
  });

  it("待機中に中断されたら取得し直さずに終了する", async () => {
    const controller = new AbortController();
    const fetchBatch = vi.fn<FetchMetadataBatch>(async () => {
      throw quotaError();
    });

    await scanMetadata(ids(3), fetchBatch, controller.signal, vi.fn(), {
      sleep: async () => controller.abort(),
    });

    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["待機秒数のない ApiError", new ApiError("Invalid Credentials", 500)],
    ["ApiError 以外", new Error("Failed to fetch")],
  ])("%s は待たずに伝える", async (_label, error) => {
    const sleep = vi.fn(noSleep);
    const fetchBatch: FetchMetadataBatch = async () => {
      throw error;
    };
    await expect(
      scanMetadata(ids(3), fetchBatch, new AbortController().signal, vi.fn(), { sleep })
    ).rejects.toThrow(error.message);
    expect(sleep).not.toHaveBeenCalled();
  });
});

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type MailMetadataResponse, METADATA_BATCH_MAX } from "../../../shared/mailApi";
import { useMetadataScan } from "./useMetadataScan";

const mail = (id: string) => ({
  id,
  from: "a@example.com",
  subject: id,
  receivedAt: "2026-11-01T00:00:00.000Z",
  snippet: "",
});

// 呼び出し側（SearchResults）と同じく、描画ごとに変わらない ids を渡す
const ONE = ["a"];
const WITH_GONE = ["a", "gone"];

describe("useMetadataScan", () => {
  it("autoStart なしは開始されるまで取得しない", () => {
    const fetchBatch = vi.fn();
    const { result } = renderHook(() => useMetadataScan(ONE, false, fetchBatch));
    expect(result.current.status).toBe("idle");
    expect(fetchBatch).not.toHaveBeenCalled();
  });

  it("取得結果と見つからなかった件数を集計して完了する", async () => {
    const fetchBatch = vi.fn(
      async (ids: string[]): Promise<MailMetadataResponse> => ({
        mails: ids.filter((id) => id !== "gone").map(mail),
        notFound: ids.filter((id) => id === "gone"),
      })
    );
    const { result } = renderHook(() => useMetadataScan(WITH_GONE, true, fetchBatch));
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current).toMatchObject({ scanned: 2, notFound: 1, mails: [mail("a")] });
  });

  it("取得に失敗したらエラーにする", async () => {
    const fetchBatch = vi.fn(async () => {
      throw new Error("HTTP 500");
    });
    const { result } = renderHook(() => useMetadataScan(ONE, true, fetchBatch));
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: "error", error: "HTTP 500" })
    );
  });

  it("失敗後に再開すると取得済みの結果を残し、失敗したバッチから取得する", async () => {
    const ids = Array.from({ length: METADATA_BATCH_MAX + 1 }, (_, i) => `id${i}`);
    let failSecond = true;
    const fetchBatch = vi.fn(async (batch: string[]): Promise<MailMetadataResponse> => {
      if (batch[0] !== "id0" && failSecond) {
        failSecond = false;
        throw new Error("HTTP 500");
      }
      return { mails: batch.map(mail), notFound: [] };
    });
    const { result } = renderHook(() => useMetadataScan(ids, true, fetchBatch));
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: "error", scanned: METADATA_BATCH_MAX })
    );

    act(() => result.current.resume());

    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.scanned).toBe(ids.length);
    expect(result.current.mails.map((m) => m.id)).toEqual(ids);
    expect(result.current.error).toBeUndefined();
    expect(fetchBatch.mock.calls.map(([batch]) => batch[0])).toEqual([
      "id0",
      `id${METADATA_BATCH_MAX}`,
      `id${METADATA_BATCH_MAX}`,
    ]);
  });

  it("取得中に中断すると取得を止めて cancelled にし、完了後の中断は状態を変えない", async () => {
    let received: AbortSignal | undefined;
    const fetchBatch = vi.fn(
      (_ids: string[], signal: AbortSignal) =>
        new Promise<MailMetadataResponse>((_resolve, reject) => {
          received = signal;
          signal.addEventListener("abort", () => reject(signal.reason));
        })
    );
    const { result } = renderHook(() => useMetadataScan(ONE, true, fetchBatch));
    await waitFor(() => expect(fetchBatch).toHaveBeenCalled());

    act(() => result.current.cancel());
    expect(received?.aborted).toBe(true);
    expect(result.current.status).toBe("cancelled");

    act(() => result.current.cancel());
    expect(result.current.status).toBe("cancelled");
  });
});

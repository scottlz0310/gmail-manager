import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MailMetadataResponse } from "../../../shared/mailApi";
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

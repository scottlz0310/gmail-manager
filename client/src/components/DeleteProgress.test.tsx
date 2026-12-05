import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventSource } from "../test/fakeEventSource";
import DeleteProgress from "./DeleteProgress";

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderProgress() {
  const onDone = vi.fn();
  const view = render(<DeleteProgress jobId="job-1" total={4} onDone={onDone} />);
  return { onDone, view, source: FakeEventSource.latest() };
}

describe("DeleteProgress", () => {
  it("ジョブの進捗ストリームに認証付きで接続し、進捗と失敗件数を表示する", () => {
    const { source } = renderProgress();
    expect(source.url).toBe("/api/jobs/job-1/stream");
    expect(source.init).toEqual({ withCredentials: true });
    expect(screen.getByText(/0 \/ 4 件/)).toBeInTheDocument();

    act(() => source.emit("progress", { done: 2, total: 4, failed: 1 }));
    expect(screen.getByText(/2 \/ 4 件/)).toHaveTextContent("（失敗: 1 件）");
  });

  it("完了したら接続を閉じて結果を渡す", () => {
    const { source, onDone } = renderProgress();
    act(() => source.emit("done", { done: 3, failed: 1, durationMs: 1200 }));
    expect(source.closed).toBe(true);
    expect(onDone).toHaveBeenCalledWith(3, 1, 1200);
  });

  it.each([
    ["サーバーが送ったエラー", { message: "disk full" }, "エラー: disk full"],
    ["接続エラー", undefined, "エラー: 接続エラーが発生しました。"],
  ])("%s → メッセージを表示して接続を閉じる", (_label, data, text) => {
    const { source } = renderProgress();
    act(() => source.emit("error", data));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(source.closed).toBe(true);
  });

  it("画面を離れたら接続を閉じる", () => {
    const { source, view } = renderProgress();
    view.unmount();
    expect(source.closed).toBe(true);
  });
});

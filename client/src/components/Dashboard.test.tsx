import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../contexts/ThemeContext";
import { FakeEventSource } from "../test/fakeEventSource";
import { jsonResponse, stubFetchRoutes } from "../test/fetchRoutes";
import Dashboard from "./Dashboard";

const alertMock = vi.fn();

beforeEach(() => {
  FakeEventSource.instances = [];
  alertMock.mockClear();
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("alert", alertMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDashboard() {
  const onLogout = vi.fn();
  render(
    <ThemeProvider>
      <Dashboard email="me@example.com" onLogout={onLogout} />
    </ThemeProvider>
  );
  return { onLogout, user: userEvent.setup() };
}

const searchButton = () => screen.getByRole("button", { name: "メールを検索" });

describe("Dashboard", () => {
  it("検索 → 削除確認 → 進捗 → 完了 → 最初に戻る、の一連の流れ", async () => {
    const fetchMock = stubFetchRoutes({
      "/api/mails/search": () => jsonResponse({ ids: ["a", "b"], count: 2 }),
      "/api/jobs": () => jsonResponse({ jobId: "job-1" }),
    });
    const { user } = renderDashboard();

    await user.click(searchButton());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      category: "promotions",
      olderThanDays: 90,
    });

    await user.click(await screen.findByRole("button", { name: "削除へ進む（2 件）" }));
    await user.click(screen.getByRole("button", { name: "2 件を完全に削除" }));
    expect(await screen.findByText("削除中...")).toBeInTheDocument();
    const source = FakeEventSource.latest();
    expect(source.url).toBe("/api/jobs/job-1/stream");

    act(() => source.emit("done", { done: 1, failed: 1, durationMs: 500 }));
    expect(screen.getByText("完了しました")).toBeInTheDocument();
    expect(screen.getByText(/削除成功:/)).toHaveTextContent(/削除成功: 1 件\s*\/ 失敗: 1 件/);
    expect(screen.getByText(/実行時間:/)).toHaveTextContent("実行時間: 0.5 秒 （2 件/秒）");

    await user.click(screen.getByRole("button", { name: "最初に戻る" }));
    expect(searchButton()).toBeInTheDocument();
  });

  it("失敗がなく実行時間 0 の完了は、成功件数だけを表示する", async () => {
    stubFetchRoutes({
      "/api/mails/search": () => jsonResponse({ ids: ["a"], count: 1 }),
      "/api/jobs": () => jsonResponse({ jobId: "job-2" }),
    });
    const { user } = renderDashboard();
    await user.click(searchButton());
    await user.click(await screen.findByRole("button", { name: "削除へ進む（1 件）" }));
    await user.click(screen.getByRole("button", { name: "1 件を完全に削除" }));
    await screen.findByText("削除中...");

    act(() => FakeEventSource.latest().emit("done", { done: 1, failed: 0, durationMs: 0 }));
    expect(screen.getByText(/削除成功:/)).toHaveTextContent("削除成功: 1 件");
    expect(screen.queryByText(/失敗:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/実行時間:/)).not.toBeInTheDocument();
  });

  it("検索結果から検索条件に戻れる", async () => {
    stubFetchRoutes({ "/api/mails/search": () => jsonResponse({ ids: ["a"], count: 1 }) });
    const { user } = renderDashboard();
    await user.click(searchButton());
    await user.click(await screen.findByRole("button", { name: "検索条件に戻る" }));
    expect(searchButton()).toBeInTheDocument();
  });

  it.each([
    [
      "検索",
      { "/api/mails/search": () => jsonResponse({ error: "quota exceeded" }, 429) },
      "検索に失敗しました: quota exceeded",
    ],
    [
      "削除ジョブの開始",
      {
        "/api/mails/search": () => jsonResponse({ ids: ["a"], count: 1 }),
        "/api/jobs": () => jsonResponse({ error: "ids が不正です" }, 400),
      },
      "削除ジョブの開始に失敗しました: ids が不正です",
    ],
  ])("%sに失敗したら理由を通知する", async (_label, routes, message) => {
    stubFetchRoutes(routes);
    const { user } = renderDashboard();
    await user.click(searchButton());
    const proceed = await screen.findByRole("button", { name: /削除へ進む|メールを検索/ });
    if (proceed.textContent?.startsWith("削除へ進む")) {
      await user.click(proceed);
      await user.click(screen.getByRole("button", { name: "1 件を完全に削除" }));
    }
    await vi.waitFor(() => expect(alertMock).toHaveBeenCalledWith(message));
  });

  it.each([
    [200, true],
    [500, false],
  ])("ログアウト（HTTP %i）", async (status, succeeded) => {
    stubFetchRoutes({ "/api/auth/logout": () => jsonResponse({}, status) });
    const { onLogout, user } = renderDashboard();
    expect(screen.getByText("me@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ログアウト" }));
    await vi.waitFor(() => expect(onLogout).toHaveBeenCalledTimes(succeeded ? 1 : 0));
    if (!succeeded) {
      expect(
        await screen.findByText("ログアウトに失敗しました。再度お試しください。")
      ).toBeInTheDocument();
    }
  });
});

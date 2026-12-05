import { describe, expect, it, mock } from "bun:test";
import { createGitHubRequest, main, type Request, remind } from "./oauth-reminder";

const issueMarker = "<!-- gmail-manager-oauth-reminder -->";
const options = {
  repository: "scottlz0310/gmail-manager",
  now: new Date("2026-10-15T00:00:00Z"),
  runUrl: "https://github.com/scottlz0310/gmail-manager/actions/runs/1",
};

function mockRequest(responses: unknown[]) {
  const calls: { path: string; body?: Record<string, string> }[] = [];
  const request: Request = async <T>(path: string, body?: Record<string, string>) => {
    calls.push({ path, body });
    if (!responses.length) throw new Error(`想定外の API 呼び出し: ${path}`);
    return responses.shift() as T;
  };
  return { request, calls };
}

describe("OAuth 利用確認リマインダー", () => {
  it("初回に運用 Issue を作成し、不明な期限と次回確認日を記載する", async () => {
    const { request, calls } = mockRequest([[], { number: 200 }]);
    await remind({ ...options, request });
    expect(calls[1].body?.body).toContain("Google の警告期限：不明");
    expect(calls[1].body?.body).toContain("次回確認日：2026-11-01");
    expect(calls[1].body?.body).toContain("@scottlz0310-user Gmail Manager");
  });

  it.each(["body", "comment"])("%s に当月通知があれば再投稿しない", async (location) => {
    const marker = "<!-- oauth-reminder:2026-10 -->";
    const { request, calls } = mockRequest([
      [{ number: 200, body: `${issueMarker}${location === "body" ? marker : ""}` }],
      location === "comment" ? [{ body: marker }] : [],
    ]);
    expect(await remind({ ...options, request })).toContain("通知済み");
    expect(calls.every((call) => !call.body)).toBe(true);
  });

  it.each([
    ["2026-10-31T15:00:00Z", "2026-11", "2026-12-01"],
    ["2026-12-31T15:00:00Z", "2027-01", "2027-02-01"],
  ])("日本時間の月境界と年越しを扱う: %s", async (date, period, nextDate) => {
    const { request, calls } = mockRequest([[{ number: 200, body: issueMarker }], [], {}]);
    await remind({ ...options, request, now: new Date(date), deadline: "2027-02-15" });
    expect(calls[2].body?.body).toContain(`oauth-reminder:${period}`);
    expect(calls[2].body?.body).toContain(`次回確認日：${nextDate}`);
    expect(calls[2].body?.body).toContain("Google の警告期限：2027-02-15");
    expect(calls[2].body?.body).toContain("@scottlz0310-user Gmail Manager");
  });

  it("Issue・コメントの2ページ目も確認して重複通知を防ぐ", async () => {
    const { request, calls } = mockRequest([
      Array.from({ length: 100 }, (_, number) => ({ number, body: "通常の Issue" })),
      [{ number: 200, body: issueMarker }],
      Array.from({ length: 100 }, () => ({ body: "過去の確認記録" })),
      [{ body: "<!-- oauth-reminder:2026-10 -->" }],
    ]);
    expect(await remind({ ...options, request })).toContain("通知済み");
    expect(calls[1].path).toContain("page=2");
    expect(calls[3].path).toContain("page=2");
    expect(calls.every((call) => !call.body)).toBe(true);
  });

  it("通知 API の失敗を成功扱いにしない", async () => {
    const { request: read } = mockRequest([[{ number: 200, body: issueMarker }], []]);
    const request: Request = (path, body) => {
      if (body) throw new Error("GitHub API HTTP 403");
      return read(path);
    };
    await expect(remind({ ...options, request })).rejects.toThrow("GitHub API HTTP 403");
  });
});

describe("createGitHubRequest", () => {
  const stubFetch = (response: Response) =>
    mock(async (_url: string | URL | Request, _init?: RequestInit) => response);

  it.each([
    ["本文なしは GET", undefined, "GET"],
    ["本文ありは JSON で POST", { body: "通知" }, "POST"],
  ])("%s", async (_label, body, method) => {
    const fetchFn = stubFetch(new Response(JSON.stringify({ number: 1 })));
    const request = createGitHubRequest("token", fetchFn as unknown as typeof fetch);

    expect(await request("/repos/o/r/issues", body)).toEqual({ number: 1 });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/o/r/issues");
    expect(init).toMatchObject({
      method,
      headers: { Authorization: "Bearer token", "X-GitHub-Api-Version": "2022-11-28" },
    });
    expect(init?.body).toBe(body ? JSON.stringify(body) : undefined);
  });

  it("HTTP エラーはパスとステータスを付けて例外にする", async () => {
    const fetchFn = stubFetch(new Response("{}", { status: 403 }));
    const request = createGitHubRequest("token", fetchFn as unknown as typeof fetch);
    await expect(request("/repos/o/r/issues")).rejects.toThrow(
      "OAuth リマインダーの GitHub API 呼び出し失敗: /repos/o/r/issues HTTP 403"
    );
  });
});

describe("main", () => {
  const env = {
    GITHUB_REPOSITORY: "o/r",
    GH_TOKEN: "token",
    GITHUB_SERVER_URL: "https://github.com",
    GITHUB_RUN_ID: "9",
  };
  // Issue 一覧が空 → 運用 Issue を作成、の 2 回の呼び出しに応答する
  const fetchFn = () => {
    const responses = [[], { number: 7 }];
    return mock(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify(responses.shift()))
    );
  };

  it.each([
    ["ステップサマリーなし", {}, []],
    [
      "ステップサマリーあり",
      { GITHUB_STEP_SUMMARY: "summary.md" },
      [["summary.md", "運用 Issue #7 を作成しました（2026-10）。\n"]],
    ],
  ])("%s: 結果をログに出し、指定があればサマリーに追記する", async (_label, extra, summaries) => {
    const fetchMock = fetchFn();
    const log = mock((_message: string) => {});
    const appendSummary = mock(async (_path: string, _text: string) => {});

    await main(
      { ...env, ...extra, OAUTH_WARNING_DEADLINE: "2026-12-01" },
      { fetchFn: fetchMock as unknown as typeof fetch, now: options.now, log, appendSummary }
    );

    expect(log).toHaveBeenCalledWith("運用 Issue #7 を作成しました（2026-10）。");
    expect(appendSummary.mock.calls).toEqual(summaries);
    const created = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { body: string };
    expect(created.body).toContain("Google の警告期限：2026-12-01");
    expect(created.body).toContain("実行履歴：https://github.com/o/r/actions/runs/9");
  });

  it.each([
    ["GITHUB_REPOSITORY", { GH_TOKEN: "token" }],
    ["GH_TOKEN", { GITHUB_REPOSITORY: "o/r" }],
  ])("%s がなければ API を呼ばずに失敗する", async (_label, partial) => {
    const fetchMock = fetchFn();
    await expect(
      main(partial, { fetchFn: fetchMock as unknown as typeof fetch, log: () => {} })
    ).rejects.toThrow("GITHUB_REPOSITORY と GH_TOKEN が必要です。");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

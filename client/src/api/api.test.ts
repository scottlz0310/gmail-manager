import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchMe, logout } from "./authApi";
import { ApiError, fetchMetadata, searchMails, startDeleteJob } from "./mailApi";

function stubFetch(response: Response) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mailApi", () => {
  const signal = new AbortController().signal;

  it.each([
    [
      "searchMails",
      () => searchMails({ category: "promotions" }),
      "/api/mails/search",
      { category: "promotions" },
      undefined,
    ],
    [
      "fetchMetadata",
      () => fetchMetadata(["a"], signal),
      "/api/mails/metadata",
      { ids: ["a"] },
      signal,
    ],
    ["startDeleteJob", () => startDeleteJob(["a"]), "/api/jobs", { ids: ["a"] }, undefined],
  ])("%s は Cookie 付きで JSON を POST し、応答を返す", async (_label, call, path, body, sig) => {
    const fetchMock = stubFetch(json({ ok: 1 }));
    expect(await call()).toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledWith(path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: sig,
    });
  });

  it.each([
    ["サーバーのエラーメッセージ", json({ error: "ids が不正です" }, 400), "ids が不正です"],
    ["メッセージなしは HTTP ステータス", json({}, 500), "HTTP 500"],
  ])("失敗時は%sで例外にする", async (_label, response, message) => {
    stubFetch(response);
    await expect(searchMails({})).rejects.toThrow(message);
  });

  it("クォータ超過の応答は HTTP ステータスと待機秒数を持つ ApiError にする", async () => {
    stubFetch(json({ error: "Quota exceeded", retryAfterSeconds: 60 }, 429));
    const err = await fetchMetadata(["a"], signal).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ message: "Quota exceeded", status: 429, retryAfterSeconds: 60 });
  });
});

describe("authApi", () => {
  it("fetchMe はログイン状態を返す", async () => {
    const fetchMock = stubFetch(json({ loggedIn: true, email: "me@example.com" }));
    expect(await fetchMe()).toEqual({ loggedIn: true, email: "me@example.com" });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", { credentials: "include" });
  });

  it.each([
    [200, true],
    [500, false],
  ])("logout は HTTP %i を成否 %s にする", async (status, ok) => {
    const fetchMock = stubFetch(json({}, status));
    expect(await logout()).toBe(ok);
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  });
});

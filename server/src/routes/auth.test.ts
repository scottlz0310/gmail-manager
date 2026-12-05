import { describe, expect, it, mock } from "bun:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { openDatabase } from "../db";
import { sessions } from "../db/schema";
import { createSessionMiddleware } from "../middleware/session";
import type { AuthClient, LoginResult } from "../services/googleAuth";
import { authSettingsFromEnv, createAuthRoutes } from "./auth";

const db = openDatabase(":memory:");

const login: LoginResult = {
  accessToken: "access",
  refreshToken: "refresh",
  expiresAt: 2_000_000_000,
  email: "user@example.com",
};

function buildApp(exchangeCode: AuthClient["exchangeCode"] = async () => login) {
  const authClient: AuthClient = {
    authorizationUrl: (state) => `https://accounts.example/consent?state=${state}`,
    exchangeCode: mock(exchangeCode),
  };
  const app = new Hono();
  app.use("*", createSessionMiddleware(db));
  app.route(
    "/api/auth",
    createAuthRoutes(
      authClient,
      {
        redirectOrigin: "http://localhost:5173",
        secureCookie: false,
      },
      db
    )
  );
  return { app, authClient };
}

const cookieValue = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(";")[0]
    .slice(name.length + 1);

describe("authSettingsFromEnv", () => {
  it.each<[string, Record<string, string | undefined>, ReturnType<typeof authSettingsFromEnv>]>([
    [
      "未設定は開発用の既定値",
      {},
      { redirectOrigin: "http://localhost:5173", secureCookie: false },
    ],
    [
      "CLIENT_ORIGIN を戻り先にする",
      { CLIENT_ORIGIN: "http://localhost:3001" },
      { redirectOrigin: "http://localhost:3001", secureCookie: false },
    ],
    [
      "GOOGLE_REDIRECT_URI のオリジンを優先し、HTTPS ならセキュア Cookie",
      {
        GOOGLE_REDIRECT_URI: "https://mail.example.com/api/auth/callback",
        CLIENT_ORIGIN: "http://localhost:3001",
      },
      { redirectOrigin: "https://mail.example.com", secureCookie: true },
    ],
  ])("%s", (_label, env, expected) => {
    expect(authSettingsFromEnv(env)).toEqual(expected);
  });
});

describe("GET /api/auth/google", () => {
  it("state Cookie を発行し、同じ state で同意画面へリダイレクトする", async () => {
    const res = await buildApp().app.request("/api/auth/google");
    const state = cookieValue(res, "oauth_state");
    expect(res.status).toBe(302);
    expect(state).toBeTruthy();
    expect(res.headers.get("location")).toBe(`https://accounts.example/consent?state=${state}`);
  });
});

describe("GET /api/auth/callback", () => {
  const callback = (app: Hono, query: string, cookieState?: string) =>
    app.request(`/api/auth/callback${query}`, {
      headers: cookieState ? { Cookie: `oauth_state=${cookieState}` } : {},
    });

  it.each([
    ["code がない", "?state=s1", "s1", "missing code"],
    ["state がない", "?code=c1", "s1", "invalid state"],
    ["state Cookie がない", "?code=c1&state=s1", undefined, "invalid state"],
    ["state が一致しない", "?code=c1&state=s1", "other", "invalid state"],
  ])("%s → 400 を返しトークンを取得しない", async (_label, query, cookieState, error) => {
    const { app, authClient } = buildApp();
    const res = await callback(app, query, cookieState);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(authClient.exchangeCode).not.toHaveBeenCalled();
  });

  it("トークンを取得できない → 500 を返しセッションを作らない", async () => {
    const { app } = buildApp(async () => null);
    const res = await callback(app, "?code=c1&state=s1", "s1");
    expect(res.status).toBe(500);
    expect(cookieValue(res, "session_id")).toBeUndefined();
  });

  it("成功 → セッションを保存して Cookie を発行し、クライアントへ戻す。その Cookie でログイン状態になる", async () => {
    const { app, authClient } = buildApp();
    const res = await callback(app, "?code=c1&state=s1", "s1");

    expect(authClient.exchangeCode).toHaveBeenCalledWith("c1");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173");
    const sessionId = cookieValue(res, "session_id");
    if (!sessionId) throw new Error("session_id Cookie が発行されていない");

    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    expect(row).toMatchObject({
      email: "user@example.com",
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: 2_000_000_000,
    });

    const me = await app.request("/api/auth/me", {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    expect(await me.json()).toEqual({ loggedIn: true, email: "user@example.com" });

    const logout = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: `session_id=${sessionId}` },
    });
    expect(await logout.json()).toEqual({ ok: true });
    expect(await db.select().from(sessions).where(eq(sessions.id, sessionId))).toEqual([]);
  });
});

describe("未ログイン", () => {
  it.each([
    ["Cookie なし", undefined],
    ["存在しない session_id", "session_id=invalid-session-id"],
  ])("GET /api/auth/me（%s）→ loggedIn: false", async (_label, cookie) => {
    const res = await buildApp().app.request("/api/auth/me", {
      headers: cookie ? { Cookie: cookie } : {},
    });
    expect(await res.json()).toEqual({ loggedIn: false });
  });

  it("POST /api/auth/logout はセッションがなくても ok: true", async () => {
    const res = await buildApp().app.request("/api/auth/logout", { method: "POST" });
    expect(await res.json()).toEqual({ ok: true });
  });
});

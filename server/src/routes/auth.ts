import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppDatabase } from "../db";
import { sessions } from "../db/schema";
import type { AuthClient } from "../services/googleAuth";
import type { HonoVariables } from "../types";

export interface AuthSettings {
  // ログイン完了後に戻すクライアントのオリジン
  redirectOrigin: string;
  // HTTPS 環境ではセキュア Cookie にする
  secureCookie: boolean;
}

export function authSettingsFromEnv(env: Record<string, string | undefined>): AuthSettings {
  const googleRedirect = env.GOOGLE_REDIRECT_URI;
  const originMatch = googleRedirect && /^(https?:\/\/[^/]+)/.exec(googleRedirect);
  return {
    redirectOrigin: originMatch ? originMatch[1] : (env.CLIENT_ORIGIN ?? "http://localhost:5173"),
    secureCookie: (googleRedirect ?? "").startsWith("https://"),
  };
}

export function createAuthRoutes(authClient: AuthClient, settings: AuthSettings, db: AppDatabase) {
  const app = new Hono<{ Variables: HonoVariables }>();

  // GET /api/auth/google → state を生成して Google 同意画面へリダイレクト
  app.get("/google", (c) => {
    const state = randomUUID();
    setCookie(c, "oauth_state", state, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 10, // 10分
      secure: settings.secureCookie,
    });
    return c.redirect(authClient.authorizationUrl(state));
  });

  // GET /api/auth/callback → state 検証・トークン取得・セッション保存
  app.get("/callback", async (c) => {
    const code = c.req.query("code");
    const returnedState = c.req.query("state");
    const storedState = getCookie(c, "oauth_state");

    if (!code) return c.json({ error: "missing code" }, 400);

    // CSRF 防止: state 検証
    if (!returnedState || !storedState || returnedState !== storedState) {
      return c.json({ error: "invalid state" }, 400);
    }
    deleteCookie(c, "oauth_state", { path: "/" });

    const login = await authClient.exchangeCode(code);
    if (!login) return c.json({ error: "failed to get tokens" }, 500);

    const sessionId = randomUUID();
    await db.insert(sessions).values({
      id: sessionId,
      email: login.email,
      accessToken: login.accessToken,
      refreshToken: login.refreshToken,
      expiresAt: login.expiresAt,
      createdAt: Math.floor(Date.now() / 1000),
    });

    setCookie(c, "session_id", sessionId, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      secure: settings.secureCookie,
    });
    return c.redirect(settings.redirectOrigin);
  });

  // POST /api/auth/logout
  app.post("/logout", async (c) => {
    const sessionId = c.get("sessionId") as string | undefined;
    if (sessionId) {
      await db.delete(sessions).where(eq(sessions.id, sessionId));
      deleteCookie(c, "session_id", { path: "/" });
    }
    return c.json({ ok: true });
  });

  // GET /api/auth/me
  app.get("/me", (c) => {
    const session = c.get("session") as { email?: string | null } | undefined;
    if (!session) return c.json({ loggedIn: false });
    return c.json({ loggedIn: true, email: session.email ?? null });
  });

  return app;
}

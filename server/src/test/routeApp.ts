import { Hono } from "hono";
import type { HonoVariables } from "../types";

export const TEST_ACCESS_TOKEN = "test-access-token";

// ログイン済み: session を直接セットして requireAuth を通す
export function authedApp(path: string, routes: Hono<{ Variables: HonoVariables }>) {
  const app = new Hono<{ Variables: HonoVariables }>();
  app.use("*", async (c, next) => {
    c.set("session", {
      id: "test-session-id",
      email: null,
      accessToken: TEST_ACCESS_TOKEN,
      refreshToken: null,
      expiresAt: null,
      createdAt: 0,
    });
    c.set("sessionId", "test-session-id");
    await next();
  });
  return app.route(path, routes);
}

// 未ログイン: session をセットしないため requireAuth が 401 を返す
export function anonymousApp(path: string, routes: Hono<{ Variables: HonoVariables }>) {
  return new Hono<{ Variables: HonoVariables }>().route(path, routes);
}

export const postJson = (app: Hono<{ Variables: HonoVariables }>, path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

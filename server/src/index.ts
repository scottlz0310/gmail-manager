import { resolve } from "node:path";
import { serveStatic } from "@hono/bun";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { DEFAULT_DB_PATH, openDatabase } from "./db";
import { apiErrorHandler } from "./middleware/errorHandler";
import { createSessionMiddleware } from "./middleware/session";
import { authSettingsFromEnv, createAuthRoutes } from "./routes/auth";
import { createJobsRoutes } from "./routes/jobs";
import { createMailsRoutes } from "./routes/mails";
import { createDbDeleteResultRecorder } from "./services/deleteResults";
import { createGmailService } from "./services/GmailService";
import { createGoogleAuthClient } from "./services/googleAuth";

const app = new Hono();
const db = openDatabase(process.env.GMAIL_MANAGER_DB_PATH ?? DEFAULT_DB_PATH);

const PORT = Number(process.env.PORT ?? 3001);
const isProd = process.env.NODE_ENV === "production";

// GOOGLE_REDIRECT_URI のオリジンから CLIENT_ORIGIN を導出
// 例: http://localhost:3001/api/auth/callback → http://localhost:3001
function getDefaultClientOrigin(): string {
  const googleRedirect = process.env.GOOGLE_REDIRECT_URI;
  if (googleRedirect) {
    const match = /^(https?:\/\/[^/]+)/.exec(googleRedirect);
    if (match) return match[1];
  }
  return isProd ? `http://localhost:${PORT}` : "http://localhost:5173";
}

const CLIENT_ORIGIN = isProd
  ? getDefaultClientOrigin()
  : (process.env.CLIENT_ORIGIN ?? getDefaultClientOrigin());

app.onError(apiErrorHandler);
app.use("*", logger());
app.use("*", cors({ origin: CLIENT_ORIGIN, credentials: true }));

// session middleware は API ルートのみに適用（静的アセットへの不要な DB ルックアップを回避）
app.use("/api/*", createSessionMiddleware(db));

app.route(
  "/api/auth",
  createAuthRoutes(createGoogleAuthClient(), authSettingsFromEnv(process.env), db)
);
app.route("/api/mails", createMailsRoutes(createGmailService));
app.route("/api/jobs", createJobsRoutes(createGmailService, createDbDeleteResultRecorder(db)));

app.get("/health", (c) => c.json({ ok: true }));

const URL = `http://localhost:${PORT}`;

if (isProd) {
  const clientDist = resolve(import.meta.dir, "../../client/dist");
  app.use("/*", serveStatic({ root: clientDist }));
  // 存在しない API エンドポイントへの GET に HTML を返さないよう明示的に 404 を返す
  app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));
  app.get("*", () => new Response(Bun.file(resolve(clientDist, "index.html"))));

  setTimeout(() => {
    const cmd =
      process.platform === "win32"
        ? ["cmd", "/c", "start", "", URL]
        : process.platform === "darwin"
          ? ["open", URL]
          : ["xdg-open", URL];
    Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" });
  }, 500);
}

console.log(`Server running on ${URL}`);

export default {
  port: PORT,
  fetch: app.fetch,
  idleTimeout: 0, // SSE の長時間接続を維持するためタイムアウトを無効化
};

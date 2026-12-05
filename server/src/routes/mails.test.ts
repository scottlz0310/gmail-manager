import { describe, expect, it, mock } from "bun:test";
import { Hono } from "hono";
import type { HonoVariables } from "../types";
import mailsRoutes from "./mails";

const receivedSignals: (AbortSignal | undefined)[] = [];

// ─── GmailService モック ───────────────────────────────────────────────────────
mock.module("../services/GmailService", () => ({
  GmailService: class MockGmailService {
    async list(_query: unknown) {
      return ["id1", "id2", "id3"];
    }
    async getMetadata(ids: string[], signal?: AbortSignal) {
      receivedSignals.push(signal);
      signal?.throwIfAborted();
      if (ids.includes("broken")) throw new Error("Gmail API error");
      return {
        mails: ids
          .filter((id) => id !== "gone")
          .map((id) => ({
            id,
            from: "a@example.com",
            subject: `subject-${id}`,
            receivedAt: "2026-11-01T00:00:00.000Z",
            snippet: "",
          })),
        notFound: ids.filter((id) => id === "gone"),
      };
    }
  },
}));

// ─── テストアプリ ──────────────────────────────────────────────────────────────

// 認証済み: session を直接セットして requireAuth をパスさせる
const authApp = new Hono<{ Variables: HonoVariables }>();
authApp.use("*", async (c, next) => {
  c.set("session", {
    id: "test-session-id",
    email: null,
    accessToken: "test-access-token",
    refreshToken: null,
    expiresAt: null,
    createdAt: 0,
  });
  c.set("sessionId", "test-session-id");
  await next();
});
authApp.route("/api/mails", mailsRoutes);

// 未認証: session をセットしないため requireAuth が 401 を返す
const unauthApp = new Hono();
unauthApp.route("/api/mails", mailsRoutes);

// ─── POST /api/mails/search ───────────────────────────────────────────────────

describe("POST /api/mails/search", () => {
  it("認証済み → ids と count を返す", async () => {
    const res = await authApp.request("/api/mails/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "promotions" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ids: string[]; count: number };
    expect(body.ids).toEqual(["id1", "id2", "id3"]);
    expect(body.count).toBe(3);
  });

  it("未認証 → 401 を返す", async () => {
    const res = await unauthApp.request("/api/mails/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "promotions" }),
    });
    expect(res.status).toBe(401);
  });
});

// ─── POST /api/mails/metadata ─────────────────────────────────────────────────

const postMetadata = (app: typeof authApp | typeof unauthApp, body: unknown) =>
  app.request("/api/mails/metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("POST /api/mails/metadata", () => {
  it("認証済み → mails と notFound を返す", async () => {
    const res = await postMetadata(authApp, { ids: ["id1", "gone"] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { mails: { id: string }[]; notFound: string[] };
    expect(body.mails.map((m) => m.id)).toEqual(["id1"]);
    expect(body.notFound).toEqual(["gone"]);
    expect(receivedSignals.at(-1)).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["ids がない", {}],
    ["query と ids の混在", { ids: ["id1"], query: {} }],
    ["ids が空", { ids: [] }],
    ["不正な ID を含む", { ids: ["id1", "a/b"] }],
    ["上限（100 件）超過", { ids: Array.from({ length: 101 }, (_, i) => `id${i}`) }],
  ])("%s → 400 を返す", async (_label, body) => {
    const res = await postMetadata(authApp, body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBeTruthy();
  });

  it("クライアントが切断したら 499 で終え、エラーとして扱わない", async () => {
    const controller = new AbortController();
    controller.abort();
    const res = await authApp.request(
      new Request("http://localhost/api/mails/metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["id1"] }),
        signal: controller.signal,
      })
    );
    expect(res.status).toBe(499);
  });

  it("切断以外の失敗はエラーとして伝播する", async () => {
    const res = await postMetadata(authApp, { ids: ["broken"] });
    expect(res.status).toBe(500);
  });

  it("未認証 → 401 を返す", async () => {
    const res = await postMetadata(unauthApp, { ids: ["id1"] });
    expect(res.status).toBe(401);
  });
});

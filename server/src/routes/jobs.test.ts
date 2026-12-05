import { describe, expect, it } from "bun:test";
import { openDatabase } from "../db";
import { createDbDeleteResultRecorder } from "../services/deleteResults";
import type { JobEvent, MailDeleter } from "../services/JobRunner";
import { anonymousApp, authedApp, postJson, TEST_ACCESS_TOKEN } from "../test/routeApp";
import { createJobsRoutes, toSseMessage } from "./jobs";

const deleteCalls: string[][] = [];
const tokens: string[] = [];
// "held" を含む削除は gate が開くまで終わらない（ストリーム接続後に進捗を出すため）
let openGate = () => {};
const gate = new Promise<void>((resolve) => {
  openGate = resolve;
});
const routes = createJobsRoutes(
  (accessToken): MailDeleter => {
    tokens.push(accessToken);
    return {
      async batchDelete(ids) {
        if (ids.includes("held")) await gate;
        deleteCalls.push(ids);
      },
    };
  },
  createDbDeleteResultRecorder(openDatabase(":memory:"))
);
const app = authedApp("/api/jobs", routes);
const anonymous = anonymousApp("/api/jobs", routes);

const startJobFor = async (ids: string[]) => {
  const res = await postJson(app, "/api/jobs", { ids });
  return ((await res.json()) as { jobId: string }).jobId;
};

describe("POST /api/jobs", () => {
  it("ログイン中のトークンで削除ジョブを開始し、UUID の jobId を返す", async () => {
    const res = await postJson(app, "/api/jobs", { ids: ["id1", "id2"] });
    expect(res.status).toBe(200);
    const { jobId } = (await res.json()) as { jobId: string };
    expect(jobId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(tokens.at(-1)).toBe(TEST_ACCESS_TOKEN);
  });

  it.each([
    ["ids がない（旧形式の query）", { query: { category: "promotions" } }],
    ["query と ids の混在", { ids: ["rejected1"], query: { category: "promotions" } }],
    ["ids が空", { ids: [] }],
    ["不正な ID を含む", { ids: ["rejected1", "id 2"] }],
  ])("%s → 400 を返しジョブを開始しない", async (_label, body) => {
    const res = await postJson(app, "/api/jobs", body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { jobId?: string }).jobId).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    expect(deleteCalls.flat()).not.toContain("rejected1");
  });

  it("未ログイン → 401 を返す", async () => {
    const res = await postJson(anonymous, "/api/jobs", { ids: ["id1"] });
    expect(res.status).toBe(401);
  });
});

describe("GET /api/jobs/:id", () => {
  it("存在するジョブの状態を返す", async () => {
    const jobId = await startJobFor(["id1"]);
    const res = await app.request(`/api/jobs/${jobId}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: jobId, total: 1 });
  });

  it.each(["/api/jobs/not-a-real-job-id", "/api/jobs/not-a-real-job-id/stream"])(
    "存在しないジョブ（%s）→ 404 を返す",
    async (path) => {
      expect((await app.request(path)).status).toBe(404);
    }
  );
});

describe("GET /api/jobs/:id/stream", () => {
  it("実行中のジョブは進捗と完了を順に送り、完了後にストリームを閉じる", async () => {
    const jobId = await startJobFor(["held", "s2"]);
    const res = await app.request(`/api/jobs/${jobId}/stream`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    openGate();
    const body = await res.text();
    expect(body.indexOf("event: progress")).toBeLessThan(body.indexOf("event: done"));
    expect(body).toContain('event: done\ndata: {"done":2,"total":2,"failed":0,');
  });

  it("完了済みのジョブは完了だけを送って閉じる", async () => {
    const jobId = await startJobFor(["s3"]);
    await new Promise((r) => setTimeout(r, 20));
    const body = await (await app.request(`/api/jobs/${jobId}/stream`)).text();
    expect(body).not.toContain("event: progress");
    expect(body).toContain('event: done\ndata: {"done":1,"total":1,"failed":0,');
  });
});

describe("toSseMessage", () => {
  it.each<[JobEvent, { event: string; data: unknown; last: boolean }]>([
    [
      { type: "progress", done: 1, total: 3, failed: 0 },
      { event: "progress", data: { done: 1, total: 3, failed: 0 }, last: false },
    ],
    [
      { type: "done", done: 2, total: 3, failed: 1, durationMs: 50 },
      { event: "done", data: { done: 2, total: 3, failed: 1, durationMs: 50 }, last: true },
    ],
    [
      { type: "error", message: "disk full" },
      { event: "error", data: { message: "disk full" }, last: true },
    ],
  ])("%o", (event, expected) => {
    const message = toSseMessage(event);
    expect({ ...message, data: JSON.parse(message.data) }).toEqual(expected);
  });
});

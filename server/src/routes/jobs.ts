import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { requireAuth } from "../middleware/session";
import type { DeleteResultRecorder } from "../services/deleteResults";
import {
  getJob,
  type JobEvent,
  type MailDeleter,
  startJob,
  subscribeJob,
} from "../services/JobRunner";
import type { HonoVariables } from "../types";
import { parseIdsRequest } from "../validation/messageIds";

// done / error を送ったらストリームを閉じる
export function toSseMessage(event: JobEvent): { event: string; data: string; last: boolean } {
  switch (event.type) {
    case "progress":
      return {
        event: "progress",
        data: JSON.stringify({ done: event.done, total: event.total, failed: event.failed }),
        last: false,
      };
    case "done":
      return {
        event: "done",
        data: JSON.stringify({
          done: event.done,
          total: event.total,
          failed: event.failed,
          durationMs: event.durationMs,
        }),
        last: true,
      };
    case "error":
      return { event: "error", data: JSON.stringify({ message: event.message }), last: true };
  }
}

export function createJobsRoutes(
  createGmail: (accessToken: string) => MailDeleter,
  recorder: DeleteResultRecorder
) {
  const app = new Hono<{ Variables: HonoVariables }>();

  app.use("*", requireAuth);

  // POST /api/jobs → 確認画面で提示した ID 群を削除するジョブを開始し、job ID を返す
  app.post("/", async (c) => {
    const parsed = parseIdsRequest(await c.req.json());
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const jobId = randomUUID();
    await startJob(jobId, createGmail(c.get("session").accessToken), parsed.ids, recorder);

    return c.json({ jobId });
  });

  // GET /api/jobs/:id → ジョブ状態確認
  app.get("/:id", (c) => {
    const job = getJob(c.req.param("id"));
    if (!job) return c.json({ error: "not found" }, 404);
    return c.json({
      id: job.id,
      status: job.status,
      total: job.total,
      done: job.done,
      failed: job.failed,
    });
  });

  // GET /api/jobs/:id/stream → SSE で進捗をストリーミング
  app.get("/:id/stream", (c) => {
    const jobId = c.req.param("id");
    if (!getJob(jobId)) return c.json({ error: "not found" }, 404);

    return streamSSE(c, async (stream) => {
      await new Promise<void>((resolve) => {
        const unsubscribe = subscribeJob(jobId, async (event) => {
          const { last, ...message } = toSseMessage(event);
          await stream.writeSSE(message);
          if (last) {
            unsubscribe();
            resolve();
          }
        });
      });
    });
  });

  return app;
}

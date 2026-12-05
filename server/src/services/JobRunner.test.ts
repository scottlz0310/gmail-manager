import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import type { DeleteResultRecorder } from "./deleteResults";
import { getJob, type JobEvent, type MailDeleter, startJob, subscribeJob } from "./JobRunner";

function fakeGmail(shouldThrow = false) {
  const deleted: string[][] = [];
  const gmail: MailDeleter = {
    async batchDelete(ids) {
      if (shouldThrow) throw new Error("Gmail API error");
      deleted.push(ids);
    },
  };
  return { gmail, deleted };
}

function fakeRecorder(overrides: Partial<DeleteResultRecorder> = {}) {
  const calls: { kind: "deleted" | "failed"; ids: string[]; error?: string }[] = [];
  const recorder: DeleteResultRecorder = {
    async deleted(ids) {
      calls.push({ kind: "deleted", ids });
    },
    async failed(ids, error) {
      calls.push({ kind: "failed", ids, error });
    },
    ...overrides,
  };
  return { recorder, calls };
}

// ジョブが done または error になるまでのイベントを集める
function collectEvents(jobId: string): Promise<JobEvent[]> {
  return new Promise((resolve, reject) => {
    const events: JobEvent[] = [];
    // 既完了ジョブへの即時通知で unsub() を呼んでも TDZ にならないよう先に初期化する
    let unsub = () => {};
    const timer = setTimeout(() => {
      unsub();
      reject(new Error("job event timeout"));
    }, 5000);
    unsub = subscribeJob(jobId, (event) => {
      events.push(event);
      if (event.type === "done" || event.type === "error") {
        clearTimeout(timer);
        unsub();
        resolve(events);
      }
    });
  });
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `msg${i}`);

describe("getJob / subscribeJob（存在しないジョブ）", () => {
  it("getJob は undefined を返す", () => {
    expect(getJob("nonexistent-id")).toBeUndefined();
  });

  it("subscribeJob は呼べる解除関数を返し、listener は呼ばれない", () => {
    const listener = mock(() => {});
    const unsubscribe = subscribeJob("nonexistent-id", listener);
    expect(() => unsubscribe()).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("startJob", () => {
  afterEach(() => {
    mock.restore();
  });

  it("渡した ID だけを削除して記録し、progress の後に done を通知する", async () => {
    const { gmail, deleted } = fakeGmail();
    const { recorder, calls } = fakeRecorder();
    const jobId = randomUUID();

    await startJob(jobId, gmail, ["a", "b"], recorder);
    expect(getJob(jobId)?.total).toBe(2);
    const events = await collectEvents(jobId);

    expect(deleted).toEqual([["a", "b"]]);
    expect(calls).toEqual([{ kind: "deleted", ids: ["a", "b"] }]);
    expect(events.map((e) => e.type)).toEqual(["progress", "done"]);
    expect(getJob(jobId)).toMatchObject({ status: "done", done: 2, failed: 0 });
  });

  it("batchDelete が失敗したチャンクは失敗として記録し、ジョブは done になる", async () => {
    const { gmail } = fakeGmail(true);
    const { recorder, calls } = fakeRecorder();
    const jobId = randomUUID();

    await startJob(jobId, gmail, ["a", "b"], recorder);
    const events = await collectEvents(jobId);

    expect(calls).toEqual([{ kind: "failed", ids: ["a", "b"], error: "Gmail API error" }]);
    expect(events.at(-1)).toMatchObject({ type: "done", done: 0, failed: 2 });
  });

  it("500 件を超えると 500 件ずつに分けて削除し、チャンクごとに進捗を通知する", async () => {
    const { gmail, deleted } = fakeGmail();
    const jobId = randomUUID();

    await startJob(jobId, gmail, ids(501), fakeRecorder().recorder);
    const events = await collectEvents(jobId);

    expect(deleted.map((chunk) => chunk.length)).toEqual([500, 1]);
    expect(
      events.filter((e) => e.type === "progress").map((e) => e.type === "progress" && e.done)
    ).toEqual([500, 501]);
  });

  it("結果の記録に失敗したらジョブを failed にして error を通知し、後からの購読にも error を返す", async () => {
    spyOn(console, "error").mockImplementation(() => {});
    const { gmail } = fakeGmail(true);
    const { recorder } = fakeRecorder({
      failed: async () => {
        throw new Error("disk full");
      },
    });
    const jobId = randomUUID();

    await startJob(jobId, gmail, ["a"], recorder);
    const events = await collectEvents(jobId);
    expect(events.at(-1)).toEqual({ type: "error", message: "disk full" });
    expect(getJob(jobId)).toMatchObject({ status: "failed", error: "disk full" });

    const late = await collectEvents(jobId);
    expect(late).toEqual([{ type: "error", message: "disk full" }]);
  });

  it("完了済みのジョブを購読すると、すぐに done を受け取る", async () => {
    const jobId = randomUUID();
    await startJob(jobId, fakeGmail().gmail, ["a"], fakeRecorder().recorder);
    await collectEvents(jobId);

    const late = await collectEvents(jobId);
    expect(late).toEqual([expect.objectContaining({ type: "done", done: 1 })]);
  });

  it("listener の失敗はログに残し、ジョブの進行を止めない", async () => {
    const errorLog = spyOn(console, "error").mockImplementation(() => {});
    const jobId = randomUUID();
    await startJob(jobId, fakeGmail().gmail, ["a"], fakeRecorder().recorder);
    subscribeJob(jobId, async () => {
      throw new Error("client gone");
    });

    await collectEvents(jobId);
    expect(getJob(jobId)?.status).toBe("done");
    expect(errorLog.mock.calls.some(([line]) => String(line).includes("client gone"))).toBe(true);
  });
});

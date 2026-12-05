import { afterEach, describe, expect, it, mock } from "bun:test";
import { randomUUID } from "node:crypto";
import type { JobEvent } from "./JobRunner";

// ─── GmailService モック ───────────────────────────────────────────────────────
// var で宣言することで Bun のホイスティング後もファクトリ内代入が可能。
// ファクトリはモジュールインポート時に遅延実行されるため、
// インスタンスメソッドからの参照は問題なく動作する。
var gmailConfig: { shouldThrow: boolean; deleted: string[][] };

mock.module("./GmailService", () => {
  gmailConfig = { shouldThrow: false, deleted: [] };
  return {
    GmailService: class MockGmailService {
      async batchDelete(ids: string[]): Promise<void> {
        if (gmailConfig.shouldThrow) throw new Error("Gmail API error");
        gmailConfig.deleted.push(ids);
      }
    },
  };
});

import { getJob, startJob, subscribeJob } from "./JobRunner";

// ─── getJob ───────────────────────────────────────────────────────────────────

describe("getJob", () => {
  it("存在しない ID は undefined を返す", () => {
    expect(getJob("nonexistent-id")).toBeUndefined();
  });
});

// ─── subscribeJob ─────────────────────────────────────────────────────────────

describe("subscribeJob", () => {
  it("存在しない ID に subscribe しても関数が返る（呼び出してもエラーにならない）", () => {
    const unsubscribe = subscribeJob("nonexistent-id", () => {});
    expect(typeof unsubscribe).toBe("function");
    expect(() => unsubscribe()).not.toThrow();
  });

  it("listener は呼ばれない（ジョブが存在しないため）", () => {
    let called = false;
    subscribeJob("nonexistent-id", () => {
      called = true;
    });
    expect(called).toBe(false);
  });
});

// ─── startJob ─────────────────────────────────────────────────────────────────

/** ジョブが done または error になるまで待機するヘルパー */
function waitForJobEvent(jobId: string): Promise<JobEvent> {
  return new Promise<JobEvent>((resolve, reject) => {
    // let で先に初期化しておくことで、既完了ジョブへの即時通知（microtask）で
    // unsub() が呼ばれる際に TDZ エラーにならないようにする
    let unsub = () => {};
    const timer = setTimeout(() => {
      unsub();
      reject(new Error("job event timeout"));
    }, 5000);
    unsub = subscribeJob(jobId, (event) => {
      if (event.type === "done" || event.type === "error") {
        clearTimeout(timer);
        unsub();
        resolve(event);
      }
    });
  });
}

describe("startJob", () => {
  afterEach(() => {
    gmailConfig.shouldThrow = false;
    gmailConfig.deleted = [];
  });

  it("ジョブがレジストリに登録される", async () => {
    const jobId = randomUUID();
    await startJob(jobId, "test-token", ["msg1"]);
    expect(getJob(jobId)?.total).toBe(1);
    await waitForJobEvent(jobId);
  });

  it("正常完了: 渡した ID だけを削除し done イベントが発火する", async () => {
    const jobId = randomUUID();
    await startJob(jobId, "test-token", ["msg1", "msg2"]);

    const event = await waitForJobEvent(jobId);
    expect(event.type).toBe("done");

    const job = getJob(jobId);
    expect(job?.status).toBe("done");
    expect(job?.total).toBe(2);
    expect(job?.done).toBe(2);
    expect(job?.failed).toBe(0);
    expect(gmailConfig.deleted).toEqual([["msg1", "msg2"]]);
  });

  it("batchDelete エラー → チャンクを失敗として数えて done になる", async () => {
    gmailConfig.shouldThrow = true;

    const jobId = randomUUID();
    await startJob(jobId, "test-token", ["msg1", "msg2"]);

    const event = await waitForJobEvent(jobId);
    expect(event.type).toBe("done");

    const job = getJob(jobId);
    expect(job?.status).toBe("done");
    expect(job?.done).toBe(0);
    expect(job?.failed).toBe(2);
  });

  it("既完了ジョブへの subscribeJob は即時 done イベントを発火する", async () => {
    const jobId = randomUUID();
    await startJob(jobId, "test-token", ["msg1"]);
    await waitForJobEvent(jobId);

    // 既に done 状態のジョブへの subscribe → Promise.resolve で即時通知される
    const secondEvent = await new Promise<JobEvent>((resolve, reject) => {
      let unsub = () => {};
      const timer = setTimeout(() => {
        unsub();
        reject(new Error("immediate notification timeout"));
      }, 1000);
      unsub = subscribeJob(jobId, (event) => {
        clearTimeout(timer);
        unsub();
        resolve(event);
      });
    });
    expect(secondEvent.type).toBe("done");
  });
});

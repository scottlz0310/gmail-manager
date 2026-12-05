import { describe, expect, it, mock } from "bun:test";
import { createPacer, mapWithConcurrency, withRetry } from "./gmailApiCall";

// テスト用: バックオフ待機を即時解決するスタブ
const noopSleep = () => Promise.resolve();

// ─── withRetry ────────────────────────────────────────────────────────────────

describe("withRetry", () => {
  it("初回で成功したときそのまま値を返す", async () => {
    const fn = mock(() => Promise.resolve(42));
    expect(await withRetry(fn, { sleep: noopSleep })).toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("429 エラーでリトライして成功する", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        if (++calls < 3) throw new Error("429 Too Many Requests");
        return "ok";
      },
      { sleep: noopSleep }
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("quotaExceeded エラーでリトライして成功する", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        if (++calls < 2) throw new Error("quotaExceeded");
        return "ok";
      },
      { sleep: noopSleep }
    );
    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });

  it("クォータ以外のエラーはリトライせず即座にスロー", async () => {
    const fn = mock(() => Promise.reject(new Error("network error")));
    await expect(withRetry(fn, { sleep: noopSleep })).rejects.toThrow("network error");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "status 429",
      Object.assign(new Error("Too many concurrent requests for user"), { status: 429 }),
    ],
    [
      "response.status 429",
      Object.assign(new Error("Too many requests"), { response: { status: 429 } }),
    ],
    [
      "status 403 の rate limit",
      Object.assign(new Error("User Rate Limit Exceeded"), { status: 403 }),
    ],
    [
      "status 403 の分単位クォータ超過（実機で観測した文言）",
      Object.assign(
        new Error(
          "Quota exceeded for quota metric 'Queries' and limit 'Previous quota: Units per minute per user' of service 'gmail.googleapis.com' for consumer 'project_number:000000000000'."
        ),
        { status: 403 }
      ),
    ],
  ])("%s でリトライして成功する", async (_label, error) => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        if (++calls < 2) throw error;
        return "ok";
      },
      { sleep: noopSleep }
    );
    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });

  it("rate limit 以外の 403 はリトライしない", async () => {
    const fn = mock(() =>
      Promise.reject(Object.assign(new Error("Insufficient Permission"), { status: 403 }))
    );
    await expect(withRetry(fn, { sleep: noopSleep })).rejects.toThrow("Insufficient Permission");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("バックオフ中に中断されたら次の試行を始めず中断理由で失敗する", async () => {
    const controller = new AbortController();
    const fn = mock(() => Promise.reject(new Error("quotaExceeded")));
    const sleep = async () => controller.abort(new Error("client disconnected"));

    await expect(withRetry(fn, { sleep, signal: controller.signal })).rejects.toThrow(
      "client disconnected"
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("最大リトライ回数（5回）を超えたらスロー（計6回呼ばれる）", async () => {
    const fn = mock(() => Promise.reject(new Error("quotaExceeded")));
    await expect(withRetry(fn, { sleep: noopSleep })).rejects.toThrow("quotaExceeded");
    expect(fn).toHaveBeenCalledTimes(6); // 初回 + 5リトライ
  });
});

// ─── createPacer ──────────────────────────────────────────────────────────────

describe("createPacer", () => {
  const fakeClock = () => {
    let time = 0;
    const waits: number[] = [];
    return {
      waits,
      advance: (ms: number) => {
        time += ms;
      },
      now: () => time,
      sleep: async (ms: number) => {
        waits.push(ms);
      },
    };
  };

  it("同時の呼び出しは 1 秒あたりの回数に合わせた間隔で順に待たせる", async () => {
    const clock = fakeClock();
    const pace = createPacer(10, clock);
    await Promise.all([pace(), pace(), pace()]);
    expect(clock.waits).toEqual([100, 200]);
  });

  it("間隔より後の呼び出しは待たない", async () => {
    const clock = fakeClock();
    const pace = createPacer(10, clock);
    await pace();
    clock.advance(150);
    await pace();
    expect(clock.waits).toEqual([]);
  });
});

// ─── mapWithConcurrency ───────────────────────────────────────────────────────

describe("mapWithConcurrency", () => {
  it("入力順を保ったまま結果を返し、同時実行数を上限以下に抑える", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapWithConcurrency([5, 1, 4, 2, 3], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
    });
    expect(result).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });

  it("空配列は即座に空配列を返す", async () => {
    expect(await mapWithConcurrency([], 3, async (n: number) => n)).toEqual([]);
  });

  it("中断されたら新しい要素を始めず中断理由で失敗する", async () => {
    const controller = new AbortController();
    const processed: number[] = [];
    await expect(
      mapWithConcurrency(
        [1, 2, 3, 4],
        1,
        async (n) => {
          processed.push(n);
          if (n === 2) controller.abort(new Error("client disconnected"));
          return n;
        },
        controller.signal
      )
    ).rejects.toThrow("client disconnected");
    expect(processed).toEqual([1, 2]);
  });

  it("失敗したら残りの要素を処理せずにエラーを伝える", async () => {
    const processed: number[] = [];
    await expect(
      mapWithConcurrency([1, 2, 3, 4], 1, async (n) => {
        processed.push(n);
        if (n === 2) throw new Error("boom");
        return n;
      })
    ).rejects.toThrow("boom");
    expect(processed).toEqual([1, 2]);
  });
});

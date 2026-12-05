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
  // sleep は指定より lateMs だけ遅れて時計を進める（イベントループの停止によるタイマーの遅れを模す）
  const fakeClock = (lateMs = 0) => {
    let time = 0;
    return {
      now: () => time,
      sleep: async (ms: number) => {
        time += ms + lateMs;
      },
    };
  };

  const startTimes = async (pace: () => Promise<void>, clock: { now: () => number }, n: number) => {
    const starts: number[] = [];
    await Promise.all(Array.from({ length: n }, () => pace().then(() => starts.push(clock.now()))));
    return starts;
  };

  it.each([
    ["遅れなし", 0, [0, 100, 200, 300]],
    ["タイマーが遅れても、実際の開始から間隔を空ける", 30, [0, 130, 260, 390]],
  ])("同時の呼び出しを順に開始させる（%s）", async (_label, lateMs, expected) => {
    const clock = fakeClock(lateMs);
    expect(await startTimes(createPacer(10, clock), clock, 4)).toEqual(expected);
  });

  it("前の開始から間隔以上たった呼び出しは待たない", async () => {
    let time = 0;
    const sleep = mock(async () => {});
    const pace = createPacer(10, { now: () => time, sleep });
    await pace();
    time = 150;
    await pace();
    expect(sleep).not.toHaveBeenCalled();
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

  it("失敗したら、処理中の要素に渡した signal を失敗理由で中断する", async () => {
    const signals: AbortSignal[] = [];
    let release!: () => void;
    const pending = new Promise<void>((r) => {
      release = r;
    });

    await expect(
      mapWithConcurrency([1, 2], 2, async (n, signal) => {
        signals.push(signal);
        if (n === 1) throw new Error("boom");
        await pending;
        return n;
      })
    ).rejects.toThrow("boom");
    release();

    expect(signals[1].aborted).toBe(true);
    expect(signals[1].reason).toEqual(new Error("boom"));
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

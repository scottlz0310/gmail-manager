const MAX_RETRIES = 5;
const INITIAL_BACKOFF_MS = 1000;

export function httpStatusOf(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const { status, response } = err as { status?: unknown; response?: { status?: unknown } };
  if (typeof status === "number") return status;
  return typeof response?.status === "number" ? response.status : undefined;
}

// Gmail のレート制限は 429 のほか 403 でも返る。403 の文言は公式の User Rate Limit Exceeded 等と、
// 実機（2026-12）で観測した「Quota exceeded for quota metric ... Units per minute per user」の両方を拾う
export function isRateLimited(err: unknown): boolean {
  const status = httpStatusOf(err);
  if (status === 429) return true;
  if (!(err instanceof Error)) return false;
  if (status === 403) return /rate ?limit|quota exceeded/i.test(err.message);
  return err.message.includes("429") || err.message.includes("quotaExceeded");
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// signal が中断されたら、次の試行を始めずに中断理由で失敗させる
export async function withRetry<T>(
  fn: () => Promise<T>,
  {
    sleep = defaultSleep,
    signal,
  }: { sleep?: (ms: number) => Promise<void>; signal?: AbortSignal } = {}
): Promise<T> {
  let backoff = INITIAL_BACKOFF_MS;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (err: unknown) {
      if (!isRateLimited(err) || attempt === MAX_RETRIES) throw err;
      await sleep(Math.min(backoff, 60_000));
      backoff *= 2;
    }
  }
  throw new Error("unreachable");
}

export type Pacer = () => Promise<void>;

// 呼び出しの開始を一定間隔に並べる。並列数だけで抑えると応答時間しだいで速度が変わり、分単位のクォータを超える。
// 予約時刻ではなく前の呼び出しが実際に始まった時刻から間隔を測り、タイマーが遅れても複数がまとめて始まらないようにする
export function createPacer(
  perSecond: number,
  { now = () => performance.now(), sleep = defaultSleep } = {}
): Pacer {
  const interval = 1000 / perSecond;
  let lastStart = Number.NEGATIVE_INFINITY;
  let queue = Promise.resolve();
  return () => {
    queue = queue.then(async () => {
      const wait = lastStart + interval - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
    });
    return queue;
  };
}

// fn に渡す signal は、呼び出し元の中断に加えて、いずれかの要素が失敗した時点でも中断される。
// 失敗を返した後に、処理中の要素が再試行などで外部呼び出しを続けないようにするため
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, signal: AbortSignal) => Promise<R>,
  signal?: AbortSignal
): Promise<R[]> {
  const failure = new AbortController();
  const itemSignal = signal ? AbortSignal.any([signal, failure.signal]) : failure.signal;
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      itemSignal.throwIfAborted();
      const index = next++;
      try {
        results[index] = await fn(items[index], itemSignal);
      } catch (err) {
        if (!failure.signal.aborted) failure.abort(err);
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

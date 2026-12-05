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
function isRateLimited(err: unknown): boolean {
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

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  signal?: AbortSignal
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      signal?.throwIfAborted();
      const index = next++;
      try {
        results[index] = await fn(items[index]);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

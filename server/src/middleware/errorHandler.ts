import type { Context } from "hono";
import type { ApiErrorResponse } from "../../../shared/mailApi";
import { isRateLimited } from "../services/gmailApiCall";

// 2026-12 の実測では、分単位クォータの超過から 5.3 秒以内に回復した。待機と再試行はクライアントが行う
export const QUOTA_RETRY_AFTER_SECONDS = 10;

// クライアントは失敗応答を JSON として読むため、想定外の例外も { error } で返す
export function apiErrorHandler(err: Error, c: Context) {
  if (isRateLimited(err)) {
    c.header("Retry-After", String(QUOTA_RETRY_AFTER_SECONDS));
    return c.json<ApiErrorResponse>(
      { error: err.message, retryAfterSeconds: QUOTA_RETRY_AFTER_SECONDS },
      429
    );
  }
  console.error(err);
  return c.json<ApiErrorResponse>({ error: err.message }, 500);
}

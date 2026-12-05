import { describe, expect, it, spyOn } from "bun:test";
import { Hono } from "hono";
import { apiErrorHandler, QUOTA_RETRY_AFTER_SECONDS } from "./errorHandler";

const appThrowing = (err: Error) => {
  const sub = new Hono().get("/fail", () => {
    throw err;
  });
  const app = new Hono();
  app.onError(apiErrorHandler);
  return app.route("/api", sub);
};

describe("apiErrorHandler", () => {
  it.each([
    [
      "403 の分単位クォータ超過",
      Object.assign(
        new Error(
          "Quota exceeded for quota metric 'Queries' and limit 'Units per minute per user'"
        ),
        { status: 403 }
      ),
    ],
    ["429", Object.assign(new Error("Too many requests"), { status: 429 })],
  ])("%s は 429 と待機秒数を JSON で返す", async (_label, err) => {
    const res = await appThrowing(err).request("/api/fail");

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(QUOTA_RETRY_AFTER_SECONDS));
    expect(await res.json()).toEqual({
      error: err.message,
      retryAfterSeconds: QUOTA_RETRY_AFTER_SECONDS,
    });
  });

  it("サブルートの想定外の例外も 500 と { error } の JSON で返し、ログに残す", async () => {
    const errorLog = spyOn(console, "error").mockImplementation(() => {});
    const err = Object.assign(new Error("Invalid Credentials"), { status: 401 });

    const res = await appThrowing(err).request("/api/fail");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Invalid Credentials" });
    expect(errorLog).toHaveBeenCalledWith(err);
    errorLog.mockRestore();
  });
});

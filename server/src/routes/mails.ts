import { Hono } from "hono";
import {
  type MailMetadataResponse,
  type MailQuery,
  type MailSearchResponse,
  METADATA_BATCH_MAX,
} from "../../../shared/mailApi";
import { requireAuth } from "../middleware/session";
import type { GmailService } from "../services/GmailService";
import type { HonoVariables } from "../types";
import { parseIdsRequest } from "../validation/messageIds";

export type MailReader = Pick<GmailService, "list" | "getMetadata">;

export function createMailsRoutes(createGmail: (accessToken: string) => MailReader) {
  const app = new Hono<{ Variables: HonoVariables }>();

  app.use("*", requireAuth);

  // POST /api/mails/search → 検索条件でメール ID 一覧を返す
  app.post("/search", async (c) => {
    const body = await c.req.json<MailQuery>();
    const ids = await createGmail(c.get("session").accessToken).list(body);
    return c.json<MailSearchResponse>({ ids, count: ids.length });
  });

  // POST /api/mails/metadata → 指定 ID の送信元・件名・日時・スニペットを返す
  app.post("/metadata", async (c) => {
    const parsed = parseIdsRequest(await c.req.json(), METADATA_BATCH_MAX);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const gmail = createGmail(c.get("session").accessToken);
    // ブラウザが「中断」で切断したら、処理中のバッチでも新しい Gmail 呼び出しを始めない
    const { signal } = c.req.raw;
    try {
      return c.json<MailMetadataResponse>(await gmail.getMetadata(parsed.ids, signal));
    } catch (err) {
      // 切断による中断は利用者の操作であり障害ではない。応答の受け手もいないため 1 行だけ記録する
      if (!signal.aborted) throw err;
      console.info(
        JSON.stringify({ action: "metadata", status: "aborted", count: parsed.ids.length })
      );
      return new Response(null, { status: 499 });
    }
  });

  return app;
}

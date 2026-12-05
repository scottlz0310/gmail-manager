import { Hono } from "hono";
import {
  type MailMetadataResponse,
  type MailQuery,
  type MailSearchResponse,
  METADATA_BATCH_MAX,
} from "../../../shared/mailApi";
import { requireAuth } from "../middleware/session";
import { GmailService } from "../services/GmailService";
import type { HonoVariables } from "../types";
import { parseMessageIds } from "../validation/messageIds";

const app = new Hono<{ Variables: HonoVariables }>();

app.use("*", requireAuth);

// POST /api/mails/search → 検索条件でメール ID 一覧を返す
app.post("/search", async (c) => {
  const session = c.get("session") as { accessToken: string };
  const body = await c.req.json<MailQuery>();

  const gmail = new GmailService(session.accessToken);
  const ids = await gmail.list(body);

  return c.json<MailSearchResponse>({ ids, count: ids.length });
});

// POST /api/mails/metadata → 指定 ID の送信元・件名・日時・スニペットを返す
app.post("/metadata", async (c) => {
  const session = c.get("session") as { accessToken: string };
  const body = await c.req.json<{ ids?: unknown }>();
  const parsed = parseMessageIds(body.ids, METADATA_BATCH_MAX);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const gmail = new GmailService(session.accessToken);
  return c.json<MailMetadataResponse>(await gmail.getMetadata(parsed.ids));
});

export default app;

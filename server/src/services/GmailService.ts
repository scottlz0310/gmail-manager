import { type gmail_v1, google } from "googleapis";
import type { MailMetadataResponse, MailQuery } from "../../../shared/mailApi";
import { withRetry } from "./gmailApiCall";
import { fetchMailMetadata } from "./mailMetadata";

export function buildQuery(query: MailQuery): string {
  const parts: string[] = [];
  if (query.category) parts.push(`category:${query.category}`);
  if (query.olderThanDays !== undefined) parts.push(`older_than:${query.olderThanDays}d`);
  if (query.isUnread !== undefined) parts.push(query.isUnread ? "is:unread" : "is:read");
  if (query.label) parts.push(`label:${query.label}`);
  return parts.join(" ");
}

export class GmailService {
  constructor(private readonly gmail: gmail_v1.Gmail) {}

  async list(query: MailQuery): Promise<string[]> {
    const q = buildQuery(query);
    const ids: string[] = [];
    let pageToken: string | undefined;

    do {
      const res = await withRetry(() =>
        this.gmail.users.messages.list({ userId: "me", q, maxResults: 500, pageToken })
      );
      const messages = res.data.messages ?? [];
      ids.push(...messages.flatMap((m) => (m.id ? [m.id] : [])));
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    return ids;
  }

  getMetadata(ids: string[], signal?: AbortSignal): Promise<MailMetadataResponse> {
    return fetchMailMetadata(this.gmail, ids, signal);
  }

  async batchDelete(ids: string[]): Promise<void> {
    await withRetry(() =>
      this.gmail.users.messages.batchDelete({ userId: "me", requestBody: { ids } })
    );
  }
}

export function createGmailService(accessToken: string): GmailService {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return new GmailService(google.gmail({ version: "v1", auth }));
}

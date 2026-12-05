import type {
  DeleteJobRequest,
  MailMetadataResponse,
  MailQuery,
  MailSearchResponse,
} from "../../../shared/mailApi";

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export function searchMails(query: MailQuery): Promise<MailSearchResponse> {
  return postJson("/api/mails/search", query);
}

export function fetchMetadata(ids: string[], signal: AbortSignal): Promise<MailMetadataResponse> {
  return postJson("/api/mails/metadata", { ids }, signal);
}

export function startDeleteJob(ids: string[]): Promise<{ jobId: string }> {
  return postJson("/api/jobs", { ids } satisfies DeleteJobRequest);
}

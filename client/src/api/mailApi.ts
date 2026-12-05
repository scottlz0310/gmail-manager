import type {
  ApiErrorResponse,
  DeleteJobRequest,
  MailMetadataResponse,
  MailQuery,
  MailSearchResponse,
} from "../../../shared/mailApi";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) {
    const { error, retryAfterSeconds } = data as Partial<ApiErrorResponse>;
    throw new ApiError(error ?? `HTTP ${res.status}`, res.status, retryAfterSeconds);
  }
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

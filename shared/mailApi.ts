// server と client が共有する /api/mails・/api/jobs の契約

export interface MailQuery {
  category?: "promotions" | "social" | "updates";
  olderThanDays?: number;
  isUnread?: boolean;
  label?: string;
}

export interface MailSearchResponse {
  ids: string[];
  count: number;
}

export interface MailMetadata {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  snippet: string;
}

export interface MailMetadataResponse {
  mails: MailMetadata[];
  // 検索後に削除・移動されて取得できなかった ID
  notFound: string[];
}

export const METADATA_BATCH_MAX = 100;

// API の失敗応答。retryAfterSeconds は Gmail のクォータ超過時のみ付き、その秒数後に再試行できる
export interface ApiErrorResponse {
  error: string;
  retryAfterSeconds?: number;
}

export interface DeleteJobRequest {
  ids: string[];
}

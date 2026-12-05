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
  threadId: string | null;
  from: string;
  subject: string;
  receivedAt: string | null;
  snippet: string;
}

export interface MailMetadataResponse {
  mails: MailMetadata[];
  // 検索後に削除・移動されて取得できなかった ID
  notFound: string[];
}

export const METADATA_BATCH_MAX = 100;

export interface DeleteJobRequest {
  ids: string[];
}

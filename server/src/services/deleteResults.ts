import { sql } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { messages } from "../db/schema";

// 削除結果の記録先。ジョブの進行と永続化を分け、記録の失敗時の挙動をテストできるようにする
export interface DeleteResultRecorder {
  deleted(ids: string[]): Promise<void>;
  failed(ids: string[], errorMessage: string): Promise<void>;
}

export function createDbDeleteResultRecorder(db: AppDatabase): DeleteResultRecorder {
  return {
    async deleted(ids) {
      await db
        .insert(messages)
        .values(
          ids.map((id) => ({
            id,
            status: "deleted" as const,
            action: "batchDelete",
            processedAt: new Date(),
          }))
        )
        .onConflictDoUpdate({
          target: messages.id,
          set: { status: "deleted", action: "batchDelete", processedAt: new Date() },
        });
    },
    async failed(ids, errorMessage) {
      await db
        .insert(messages)
        .values(
          ids.map((id) => ({
            id,
            status: "failed" as const,
            action: "batchDelete",
            errorMessage,
            processedAt: new Date(),
          }))
        )
        .onConflictDoUpdate({
          target: messages.id,
          set: {
            status: "failed",
            action: "batchDelete",
            errorMessage: sql`excluded.error_message`,
            processedAt: new Date(),
          },
        });
    },
  };
}

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

export const DEFAULT_DB_PATH = resolve(import.meta.dir, "../../../data/gmail-manager.db");

// DB はエントリポイントで開いて各所へ渡す。import しただけではファイルを開かないため、
// テストは環境変数に関係なく自前のメモリ DB を使い、利用者の実 DB に触れない
export function openDatabase(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  const sqlite = new Database(path, { create: true });
  sqlite.exec("PRAGMA journal_mode = WAL;");

  // テーブルが存在しなければ作成（マイグレーション不要）
  sqlite.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id           TEXT PRIMARY KEY,
    thread_id    TEXT,
    labels       TEXT,
    status       TEXT NOT NULL,
    action       TEXT,
    error_message TEXT,
    processed_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS sync_state (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id            TEXT PRIMARY KEY,
    email         TEXT,
    access_token  TEXT NOT NULL,
    refresh_token TEXT,
    expires_at    INTEGER,
    created_at    INTEGER NOT NULL
  );
`);

  return drizzle(sqlite, { schema });
}

export type AppDatabase = ReturnType<typeof openDatabase>;

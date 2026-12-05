// テストは利用者の実 DB（data/gmail-manager.db）ではなくメモリ上の DB を使う
process.env.GMAIL_MANAGER_DB_PATH = ":memory:";

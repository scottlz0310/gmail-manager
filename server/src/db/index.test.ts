import { afterAll, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./index";
import { messages } from "./schema";

const tempDir = mkdtempSync(join(tmpdir(), "gmail-manager-db-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

describe("openDatabase", () => {
  it.each([
    ["メモリ上の DB", () => ":memory:"],
    [
      "存在しないディレクトリのファイル DB（ディレクトリを作る）",
      () => join(tempDir, "nested", "test.db"),
    ],
  ])("%s を開き、テーブルを作成する", async (_label, pathOf) => {
    const path = pathOf();
    const db = openDatabase(path);
    await db.insert(messages).values({ id: "m1", status: "deleted" });
    expect(await db.select().from(messages)).toHaveLength(1);
    if (path !== ":memory:") expect(existsSync(path)).toBe(true);
    // 未完了の文が残っていても閉じる。Windows では開いたままのファイルを削除できない
    db.$client.close(true);
  });
});

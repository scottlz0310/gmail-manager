import { describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { openDatabase } from "../db";
import { messages } from "../db/schema";
import { createDbDeleteResultRecorder } from "./deleteResults";

const db = openDatabase(":memory:");
const dbDeleteResultRecorder = createDbDeleteResultRecorder(db);

const rowsOf = (ids: string[]) =>
  db
    .select({ id: messages.id, status: messages.status, errorMessage: messages.errorMessage })
    .from(messages)
    .where(inArray(messages.id, ids));

describe("dbDeleteResultRecorder", () => {
  it("削除成功と失敗を記録し、同じ ID は最新の結果で上書きする", async () => {
    const [a, b] = [randomUUID(), randomUUID()];

    await dbDeleteResultRecorder.failed([a, b], "quota exceeded");
    expect(await rowsOf([a, b])).toEqual(
      expect.arrayContaining([
        { id: a, status: "failed", errorMessage: "quota exceeded" },
        { id: b, status: "failed", errorMessage: "quota exceeded" },
      ])
    );

    await dbDeleteResultRecorder.deleted([a]);
    await dbDeleteResultRecorder.failed([b], "network error");
    expect(await rowsOf([a, b])).toEqual(
      expect.arrayContaining([
        { id: a, status: "deleted", errorMessage: "quota exceeded" },
        { id: b, status: "failed", errorMessage: "network error" },
      ])
    );
  });
});

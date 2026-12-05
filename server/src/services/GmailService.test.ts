import { describe, expect, it, mock } from "bun:test";
import type { gmail_v1 } from "googleapis";
import type { MailQuery } from "../../../shared/mailApi";
import { buildQuery, createGmailService, GmailService } from "./GmailService";

describe("buildQuery", () => {
  it.each<[string, MailQuery, string]>([
    ["空のクエリ", {}, ""],
    ["category", { category: "promotions" }, "category:promotions"],
    ["olderThanDays", { olderThanDays: 30 }, "older_than:30d"],
    ["olderThanDays が 0", { olderThanDays: 0 }, "older_than:0d"],
    ["未読のみ", { isUnread: true }, "is:unread"],
    ["既読のみ", { isUnread: false }, "is:read"],
    ["label", { label: "work" }, "label:work"],
    [
      "組み合わせ",
      { category: "promotions", olderThanDays: 30, isUnread: false, label: "test" },
      "category:promotions older_than:30d is:read label:test",
    ],
  ])("%s", (_label, query, expected) => {
    expect(buildQuery(query)).toBe(expected);
  });
});

type ListParams = gmail_v1.Params$Resource$Users$Messages$List;

const fakeGmail = (messages: Record<string, unknown>) =>
  ({ users: { messages } }) as unknown as gmail_v1.Gmail;

describe("GmailService", () => {
  it("list は nextPageToken をたどって全ページの ID を集め、ID のない要素は除く", async () => {
    const pages: Record<string, gmail_v1.Schema$ListMessagesResponse> = {
      first: { messages: [{ id: "a" }, { id: "b" }], nextPageToken: "p2" },
      p2: { messages: [{ id: "c" }, {}] },
    };
    const list = mock(async (params: ListParams) => ({ data: pages[params.pageToken ?? "first"] }));

    const ids = await new GmailService(fakeGmail({ list })).list({ category: "promotions" });

    expect(ids).toEqual(["a", "b", "c"]);
    expect(list.mock.calls.map(([params]) => params)).toEqual([
      { userId: "me", q: "category:promotions", maxResults: 500, pageToken: undefined },
      { userId: "me", q: "category:promotions", maxResults: 500, pageToken: "p2" },
    ]);
  });

  it("list は該当なし（messages なし）を空配列にする", async () => {
    const list = mock(async () => ({ data: {} }));
    expect(await new GmailService(fakeGmail({ list })).list({})).toEqual([]);
  });

  it("batchDelete は渡した ID をそのまま要求する", async () => {
    const batchDelete = mock(async () => ({ data: {} }));
    await new GmailService(fakeGmail({ batchDelete })).batchDelete(["a", "b"]);
    expect(batchDelete).toHaveBeenCalledWith({ userId: "me", requestBody: { ids: ["a", "b"] } });
  });

  it("getMetadata は同じクライアントでメタデータを取得する", async () => {
    const get = mock(async ({ id }: { id: string }) => ({
      data: { id, internalDate: "0", snippet: "", payload: { headers: [] } },
    }));
    const result = await new GmailService(fakeGmail({ get })).getMetadata(["a"]);
    expect(result).toEqual({
      mails: [
        { id: "a", from: "", subject: "", receivedAt: new Date(0).toISOString(), snippet: "" },
      ],
      notFound: [],
    });
  });

  it("createGmailService はアクセストークンから GmailService を作る", () => {
    expect(createGmailService("token")).toBeInstanceOf(GmailService);
  });
});

import { describe, expect, it, mock } from "bun:test";
import type { gmail_v1 } from "googleapis";
import { decodeHtmlEntities, fetchMailMetadata, toMailMetadata } from "./mailMetadata";

describe("decodeHtmlEntities", () => {
  it.each([
    ["名前付き実体参照", "Tom &amp; Jerry &lt;b&gt; &quot;x&quot;", 'Tom & Jerry <b> "x"'],
    ["10 進数値参照", "It&#39;s", "It's"],
    ["16 進数値参照（大文字 X も許可）", "&#x41;&#X42;", "AB"],
    ["サロゲートペアの数値参照", "&#128231;", "📧"],
    ["未知の名前付き参照は維持", "&unknown; &amp;", "&unknown; &"],
    ["範囲外の数値参照は維持", "&#x110000;", "&#x110000;"],
    ["参照を含まない文字列は不変", "請求書 No.123", "請求書 No.123"],
  ])("%s", (_label, input, expected) => {
    expect(decodeHtmlEntities(input)).toBe(expected);
  });
});

describe("toMailMetadata", () => {
  it("ヘッダー名の大文字・小文字を区別せず送信元と件名を取り出す", () => {
    expect(
      toMailMetadata({
        id: "abc123",
        threadId: "thread1",
        internalDate: "1733400000000",
        snippet: "ご利用明細 &amp; 領収書",
        payload: {
          headers: [
            { name: "from", value: "Shop <shop@example.com>" },
            { name: "SUBJECT", value: "【領収書】No.0001" },
          ],
        },
      })
    ).toEqual({
      id: "abc123",
      threadId: "thread1",
      from: "Shop <shop@example.com>",
      subject: "【領収書】No.0001",
      receivedAt: new Date(1733400000000).toISOString(),
      snippet: "ご利用明細 & 領収書",
    });
  });

  it("欠けている項目は空文字・null で返す", () => {
    expect(toMailMetadata({ id: "abc123" })).toEqual({
      id: "abc123",
      threadId: null,
      from: "",
      subject: "",
      receivedAt: null,
      snippet: "",
    });
  });

  it("id がない応答はエラーにする", () => {
    expect(() => toMailMetadata({})).toThrow("message id");
  });
});

describe("fetchMailMetadata", () => {
  const fakeGmail = (
    get: (
      params: { id: string },
      options: { signal?: AbortSignal }
    ) => Promise<{ data: gmail_v1.Schema$Message }>
  ) => ({ users: { messages: { get } } }) as unknown as gmail_v1.Gmail;

  it("metadata 形式で取得し、404 の ID は notFound に分ける", async () => {
    const get = mock(async ({ id }: { id: string }) => {
      if (id === "gone") {
        throw Object.assign(new Error("Requested entity was not found."), { status: 404 });
      }
      return { data: { id, payload: { headers: [{ name: "Subject", value: `subject-${id}` }] } } };
    });

    const result = await fetchMailMetadata(fakeGmail(get), ["a1", "gone", "b2"]);

    expect(result.mails.map((m) => [m.id, m.subject])).toEqual([
      ["a1", "subject-a1"],
      ["b2", "subject-b2"],
    ]);
    expect(result.notFound).toEqual(["gone"]);
    expect(get.mock.calls[0][0]).toMatchObject({
      userId: "me",
      id: "a1",
      format: "metadata",
      metadataHeaders: ["From", "Subject"],
    });
  });

  it("中断シグナルを Gmail 呼び出しへ渡し、中断後は新しい取得を始めない", async () => {
    const controller = new AbortController();
    const signals: (AbortSignal | undefined)[] = [];
    const get = mock(async ({ id }: { id: string }, { signal }: { signal?: AbortSignal }) => {
      signals.push(signal);
      // 最初の並列分（5 件）を開始した時点で中断する
      if (signals.length === 5) controller.abort(new Error("client disconnected"));
      await Promise.resolve();
      return { data: { id } };
    });
    const ids = Array.from({ length: 100 }, (_, i) => `id${i}`);

    await expect(fetchMailMetadata(fakeGmail(get), ids, controller.signal)).rejects.toThrow(
      "client disconnected"
    );
    expect(get).toHaveBeenCalledTimes(5);
    expect(signals.every((s) => s === controller.signal)).toBe(true);
  });

  it("404 以外のエラーは伝える", async () => {
    const gmail = fakeGmail(async () => {
      throw Object.assign(new Error("Invalid Credentials"), { status: 401 });
    });
    await expect(fetchMailMetadata(gmail, ["a1"])).rejects.toThrow("Invalid Credentials");
  });
});

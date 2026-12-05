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

// 実 Gmail の format=metadata 応答（metadataHeaders=From,Subject）と同じ項目構成。値は架空
const realShapedMessage = (overrides: gmail_v1.Schema$Message = {}): gmail_v1.Schema$Message => ({
  id: "19a2b3c4d5e6f708",
  threadId: "19a2b3c4d5e6f708",
  labelIds: ["INBOX", "CATEGORY_UPDATES"],
  snippet: "ご利用明細 &amp; 領収書 &lt;No.0001&gt; It&#39;s",
  payload: {
    mimeType: "multipart/alternative",
    headers: [
      { name: "From", value: "Shop <shop@example.com>" },
      { name: "Subject", value: "【領収書】No.0001" },
    ],
  },
  sizeEstimate: 12345,
  historyId: "987654",
  internalDate: "1733400000000",
  ...overrides,
});

describe("toMailMetadata", () => {
  it("実応答の形から送信元・件名・日時・デコード済みスニペットを取り出す", () => {
    expect(toMailMetadata(realShapedMessage())).toEqual({
      id: "19a2b3c4d5e6f708",
      from: "Shop <shop@example.com>",
      subject: "【領収書】No.0001",
      receivedAt: new Date(1733400000000).toISOString(),
      snippet: "ご利用明細 & 領収書 <No.0001> It's",
    });
  });

  it.each([
    [
      "ヘッダー名が小文字・大文字",
      [
        { name: "from", value: "a@example.com" },
        { name: "SUBJECT", value: "件名" },
      ],
      "a@example.com",
      "件名",
    ],
    [
      "Subject ヘッダーなし（RFC 上省略可能）",
      [{ name: "From", value: "a@example.com" }],
      "a@example.com",
      "",
    ],
    ["ヘッダーなし", [], "", ""],
  ])("%s", (_label, headers, from, subject) => {
    const mail = toMailMetadata(
      realShapedMessage({ payload: { mimeType: "text/plain", headers } })
    );
    expect([mail.from, mail.subject]).toEqual([from, subject]);
  });

  it("本文が空のメールの空スニペットはそのまま返す", () => {
    expect(toMailMetadata(realShapedMessage({ snippet: "" })).snippet).toBe("");
  });

  it.each([
    ["id", { id: undefined }],
    ["internalDate", { internalDate: undefined }],
    ["snippet", { snippet: undefined }],
    ["internalDate, snippet", { internalDate: null, snippet: null }],
  ])("%s の欠落は項目名つきのエラーにする", (missing, overrides) => {
    expect(() => toMailMetadata(realShapedMessage(overrides))).toThrow(
      `必須項目がありません: ${missing}`
    );
  });
});

describe("fetchMailMetadata", () => {
  const noPace = async () => {};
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
      return {
        data: realShapedMessage({
          id,
          payload: {
            mimeType: "text/plain",
            headers: [{ name: "Subject", value: `subject-${id}` }],
          },
        }),
      };
    });

    const result = await fetchMailMetadata(fakeGmail(get), ["a1", "gone", "b2"], undefined, noPace);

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
      // 5 件目を開始した時点で中断する
      if (signals.length === 5) controller.abort(new Error("client disconnected"));
      await Promise.resolve();
      return { data: realShapedMessage({ id }) };
    });
    const ids = Array.from({ length: 100 }, (_, i) => `id${i}`);

    await expect(fetchMailMetadata(fakeGmail(get), ids, controller.signal, noPace)).rejects.toThrow(
      "client disconnected"
    );
    expect(get).toHaveBeenCalledTimes(5);
    expect(signals.every((s) => s?.aborted)).toBe(true);
  });

  it("再試行を含む各 Gmail 呼び出しの前に速度調整を待つ", async () => {
    const events: string[] = [];
    const pace = async () => {
      events.push("pace");
    };
    let calls = 0;
    const get = mock(async ({ id }: { id: string }) => {
      events.push(`get:${id}`);
      if (++calls === 1) {
        throw Object.assign(new Error("Quota exceeded for quota metric 'Queries'"), {
          status: 403,
        });
      }
      return { data: realShapedMessage({ id }) };
    });

    await fetchMailMetadata(fakeGmail(get), ["a1"], undefined, pace);

    expect(events).toEqual(["pace", "get:a1", "pace", "get:a1"]);
  });

  it("1 件が失敗したら、速度調整で待っていた別の ID の Gmail 呼び出しを始めない", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    let paces = 0;
    const pace = () => (++paces === 1 ? Promise.resolve() : held);
    const get = mock(async ({ id }: { id: string }) => {
      if (id === "a1") throw Object.assign(new Error("Invalid Credentials"), { status: 401 });
      return { data: realShapedMessage({ id }) };
    });

    await expect(fetchMailMetadata(fakeGmail(get), ["a1", "b2"], undefined, pace)).rejects.toThrow(
      "Invalid Credentials"
    );
    release();
    await new Promise((r) => setTimeout(r, 0));

    expect(get.mock.calls.map(([params]) => params.id)).toEqual(["a1"]);
  });

  it("404 以外のエラーは伝える", async () => {
    const gmail = fakeGmail(async () => {
      throw Object.assign(new Error("Invalid Credentials"), { status: 401 });
    });
    await expect(fetchMailMetadata(gmail, ["a1"], undefined, noPace)).rejects.toThrow(
      "Invalid Credentials"
    );
  });
});

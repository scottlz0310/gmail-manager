import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MailMetadata } from "../../../shared/mailApi";
import { DEFAULT_REGEX_FILTER, type RegexFilter } from "../lib/mailFilter";
import SearchResults from "./SearchResults";

const MAILS: Record<string, MailMetadata> = {
  m1: {
    id: "m1",
    from: "Shop <billing@shop.example>",
    subject: "【領収書】ご注文 No.1001",
    receivedAt: "2026-11-01T01:00:00.000Z",
    snippet: "お買い上げありがとうございます",
  },
  m2: {
    id: "m2",
    from: "News <news@media.example>",
    subject: "週刊ニュース",
    receivedAt: "2026-11-02T01:00:00.000Z",
    snippet: "今週のトピック",
  },
  m3: {
    id: "m3",
    from: "Hotel <reserve@hotel.example>",
    subject: "予約確認 No.2002",
    receivedAt: "2026-11-03T01:00:00.000Z",
    snippet: "ご予約を承りました",
  },
};

const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  const { ids } = JSON.parse(String(init?.body)) as { ids: string[] };
  return new Response(
    JSON.stringify({ mails: ids.map((id) => MAILS[id]).filter(Boolean), notFound: [] })
  );
});

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderResults(filter: Partial<RegexFilter> = {}) {
  const onDelete = vi.fn(async (_ids: string[]) => {});
  render(
    <SearchResults
      ids={["m1", "m2", "m3"]}
      initialFilter={{ ...DEFAULT_REGEX_FILTER, ...filter }}
      email="me@example.com"
      onDelete={onDelete}
      onBack={vi.fn()}
    />
  );
  return { onDelete, user: userEvent.setup() };
}

const subjects = () => screen.queryAllByRole("link").map((a) => a.textContent);

describe("SearchResults", () => {
  it("正規表現ありの検索結果はメール情報を自動取得し、一致したメールだけを一覧表示する", async () => {
    renderResults({ pattern: "No\\.\\d+" });

    await waitFor(() =>
      expect(subjects()).toEqual(["【領収書】ご注文 No.1001", "予約確認 No.2002"])
    );
    expect(screen.getByText(/正規表現に一致:/)).toHaveTextContent(
      "正規表現に一致: 2 件（取得済み 3 件中）"
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/mails/metadata",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("各メールに Gmail の該当メッセージを別タブで開くリンクを付ける", async () => {
    renderResults({ pattern: "領収書" });

    const link = await screen.findByRole("link", { name: "【領収書】ご注文 No.1001" });
    expect(link).toHaveAttribute(
      "href",
      "https://mail.google.com/mail/?authuser=me%40example.com#all/m1"
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("正規表現なしの検索結果は自動取得せず、件数と削除導線のみを表示する", async () => {
    const { user } = renderResults();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "削除へ進む（3 件）" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "一覧を表示" }));
    await waitFor(() => expect(subjects()).toHaveLength(3));
  });

  it("不正な正規表現はエラーを表示し、一覧を空にして削除へ進めない", async () => {
    const { user } = renderResults({ pattern: "No" });
    await waitFor(() => expect(subjects()).toHaveLength(2));

    const input = screen.getByLabelText("正規表現パターン");
    await user.clear(input);
    await user.type(input, "[[(");

    expect(await screen.findByRole("alert")).toHaveTextContent("正規表現が不正です");
    await waitFor(() => expect(subjects()).toEqual([]));
    expect(screen.queryByRole("button", { name: /削除へ進む/ })).not.toBeInTheDocument();
  });

  it("大文字・小文字の区別を切り替えると即座に再絞り込みする", async () => {
    const { user } = renderResults({ pattern: "SHOP", ignoreCase: true });
    await waitFor(() => expect(subjects()).toEqual(["【領収書】ご注文 No.1001"]));

    await user.click(screen.getByLabelText("大文字・小文字を区別しない（i）"));

    await waitFor(() => expect(subjects()).toEqual([]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("削除は確認パネルを経由し、一致した ID と件数だけを渡す", async () => {
    const { user, onDelete } = renderResults({ pattern: "No\\.\\d+" });
    await waitFor(() => expect(subjects()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "削除へ進む（2 件）" }));
    const panel = screen.getByRole("region", { name: "削除の確認" });
    expect(panel).toHaveTextContent("に一致した 2 件だけを削除します");
    expect(screen.getByLabelText("正規表現パターン")).toBeDisabled();
    expect(onDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "2 件を完全に削除" }));
    expect(onDelete).toHaveBeenCalledWith(["m1", "m3"]);
  });

  it("確認パネルで「戻る」を選ぶと削除せずに閲覧へ戻る", async () => {
    const { user, onDelete } = renderResults({ pattern: "No" });
    await waitFor(() => expect(subjects()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "削除へ進む（2 件）" }));
    await user.click(screen.getByRole("button", { name: "戻る" }));

    expect(screen.queryByRole("region", { name: "削除の確認" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("正規表現パターン")).toBeEnabled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("メール情報の取得に失敗したらエラーを表示し、正規表現での削除を止める", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({ error: "Invalid Credentials" }), { status: 401 })
    );
    renderResults({ pattern: "No" });

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid Credentials");
    expect(screen.getByText("メール情報の取得に失敗したため削除できません")).toBeInTheDocument();
  });

  it("失敗後に「続きから再開」を選ぶと取得し直し、一覧と削除導線が戻る", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({ error: "Internal" }), { status: 500 })
    );
    const { user } = renderResults({ pattern: "No" });
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "続きから再開" }));

    await waitFor(() =>
      expect(subjects()).toEqual(["【領収書】ご注文 No.1001", "予約確認 No.2002"])
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "削除へ進む（2 件）" })).toBeInTheDocument();
  });

  it("Gmail のクォータ超過では残り秒数を表示して待ち、自動で取得し直す", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ error: "Quota exceeded", retryAfterSeconds: 1 }), {
          status: 429,
        })
    );
    renderResults({ pattern: "No" });

    expect(
      await screen.findByText(/Gmail の利用上限に達したため待機中（残り 1 秒）/)
    ).toBeInTheDocument();
    await waitFor(() => expect(subjects()).toHaveLength(2), { timeout: 3000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

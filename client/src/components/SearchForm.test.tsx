import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_REGEX_FILTER } from "../lib/mailFilter";
import SearchForm from "./SearchForm";

function renderForm() {
  const onSearch = vi.fn();
  render(
    <SearchForm
      initial={{
        query: { category: "promotions", olderThanDays: 90 },
        filter: DEFAULT_REGEX_FILTER,
      }}
      onSearch={onSearch}
      loading={false}
    />
  );
  return { onSearch, user: userEvent.setup() };
}

describe("SearchForm", () => {
  it("検索条件と正規表現フィルタを渡す", async () => {
    const { onSearch, user } = renderForm();

    await user.type(screen.getByLabelText("正規表現パターン"), "請求書");
    await user.click(screen.getByLabelText("本文スニペット"));
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    expect(onSearch).toHaveBeenCalledWith({
      query: { category: "promotions", olderThanDays: 90, isUnread: undefined, label: undefined },
      filter: { pattern: "請求書", ignoreCase: true, fields: ["from", "subject"] },
    });
  });

  it.each([
    ["不正な正規表現", "(abc", [], "正規表現が不正です"],
    ["照合対象なし", "abc", ["送信元", "件名", "本文スニペット"], "1 つ以上選択"],
  ])("%s → エラーを表示して検索できない", async (_label, pattern, uncheck, message) => {
    const { onSearch, user } = renderForm();

    await user.type(screen.getByLabelText("正規表現パターン"), pattern);
    for (const name of uncheck) await user.click(screen.getByLabelText(name));

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "メールを検索" })).toBeDisabled();
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("各検索条件の入力を反映し、未指定の項目は送らない", async () => {
    const { onSearch, user } = renderForm();

    await user.selectOptions(screen.getByLabelText("カテゴリ"), "social");
    await user.clear(screen.getByLabelText("〇日以上前のメール"));
    await user.type(screen.getByLabelText("〇日以上前のメール"), "30");
    await user.selectOptions(screen.getByLabelText("既読 / 未読"), "unread");
    await user.type(screen.getByLabelText("ラベル（任意）"), "  news  ");
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    await user.selectOptions(screen.getByLabelText("カテゴリ"), "");
    await user.selectOptions(screen.getByLabelText("既読 / 未読"), "read");
    await user.clear(screen.getByLabelText("ラベル（任意）"));
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    await user.selectOptions(screen.getByLabelText("既読 / 未読"), "");
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    expect(onSearch.mock.calls.map(([input]) => input.query)).toEqual([
      { category: "social", olderThanDays: 30, isUnread: true, label: "news" },
      { category: undefined, olderThanDays: 30, isUnread: false, label: undefined },
      { category: undefined, olderThanDays: 30, isUnread: undefined, label: undefined },
    ]);
  });

  it("日数を空欄にすると日数を指定せずに検索する", async () => {
    const { onSearch, user } = renderForm();
    const days = screen.getByLabelText("〇日以上前のメール");

    await user.clear(days);
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    expect(days).toHaveValue(null);
    expect(onSearch).toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.objectContaining({ olderThanDays: undefined }) })
    );
  });

  it("日数が未指定の初期値では空欄を表示する", () => {
    render(
      <SearchForm
        initial={{ query: {}, filter: DEFAULT_REGEX_FILTER }}
        onSearch={vi.fn()}
        loading={false}
      />
    );
    expect(screen.getByLabelText("〇日以上前のメール")).toHaveValue(null);
  });

  it.each(["0", "-5", "1.5"])("日数 %s は入力検証で止め、検索しない", async (value) => {
    const { onSearch, user } = renderForm();
    const days = screen.getByLabelText("〇日以上前のメール");

    await user.clear(days);
    await user.type(days, value);
    await user.click(screen.getByRole("button", { name: "メールを検索" }));

    expect(days).toBeInvalid();
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("検索中はボタンを無効にして表示を変える", () => {
    render(
      <SearchForm
        initial={{ query: {}, filter: DEFAULT_REGEX_FILTER }}
        onSearch={vi.fn()}
        loading
      />
    );
    expect(screen.getByRole("button", { name: "検索中..." })).toBeDisabled();
  });
});

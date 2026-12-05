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
});

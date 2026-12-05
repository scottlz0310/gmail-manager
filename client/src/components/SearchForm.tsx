import { useState } from "react";
import type { MailQuery } from "../../../shared/mailApi";
import { compileFilter, type RegexFilter } from "../lib/mailFilter";
import RegexFilterFields from "./RegexFilterFields";

export interface SearchInput {
  query: MailQuery;
  filter: RegexFilter;
}

interface Props {
  initial: SearchInput;
  onSearch: (input: SearchInput) => void;
  loading: boolean;
}

export default function SearchForm({ initial, onSearch, loading }: Props) {
  const [category, setCategory] = useState<MailQuery["category"]>(initial.query.category);
  // 空欄（指定なし）を表せるよう、入力欄の文字列のまま持つ。値の検証は min・step の入力検証に任せる
  const [olderThanDays, setOlderThanDays] = useState(initial.query.olderThanDays?.toString() ?? "");
  const [isUnread, setIsUnread] = useState<boolean | undefined>(initial.query.isUnread);
  const [label, setLabel] = useState(initial.query.label ?? "");
  const [filter, setFilter] = useState(initial.filter);
  const compiled = compileFilter(filter);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (compiled.status === "invalid") return;
    onSearch({
      query: {
        category: category || undefined,
        olderThanDays: olderThanDays === "" ? undefined : Number(olderThanDays),
        isUnread,
        label: label.trim() || undefined,
      },
      filter,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 flex flex-col gap-5"
    >
      <h2 className="font-semibold text-gray-800 dark:text-gray-100">検索条件</h2>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="category" className="text-sm font-medium text-gray-700 dark:text-gray-200">
          カテゴリ
        </label>
        <select
          id="category"
          value={category ?? ""}
          onChange={(e) => setCategory((e.target.value as MailQuery["category"]) || undefined)}
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">指定なし</option>
          <option value="promotions">プロモーション</option>
          <option value="social">ソーシャル</option>
          <option value="updates">最新情報</option>
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="olderThanDays"
          className="text-sm font-medium text-gray-700 dark:text-gray-200"
        >
          〇日以上前のメール
        </label>
        <input
          id="olderThanDays"
          type="number"
          min={1}
          step={1}
          value={olderThanDays}
          onChange={(e) => setOlderThanDays(e.target.value)}
          placeholder="例: 90（空欄で指定なし）"
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="isUnread" className="text-sm font-medium text-gray-700 dark:text-gray-200">
          既読 / 未読
        </label>
        <select
          id="isUnread"
          value={isUnread === undefined ? "" : isUnread ? "unread" : "read"}
          onChange={(e) => {
            if (e.target.value === "") setIsUnread(undefined);
            else setIsUnread(e.target.value === "unread");
          }}
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">指定なし</option>
          <option value="read">既読のみ</option>
          <option value="unread">未読のみ</option>
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="label" className="text-sm font-medium text-gray-700 dark:text-gray-200">
          ラベル（任意）
        </label>
        <input
          id="label"
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="例: newsletter"
          className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <RegexFilterFields
        value={filter}
        onChange={setFilter}
        error={compiled.status === "invalid" ? compiled.error : undefined}
      />

      <button
        type="submit"
        disabled={loading || compiled.status === "invalid"}
        className="py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium transition-colors"
      >
        {loading ? "検索中..." : "メールを検索"}
      </button>
    </form>
  );
}

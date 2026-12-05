import { useState } from "react";
import type { MailMetadata } from "../../../shared/mailApi";
import { gmailMessageUrl } from "../lib/gmailLink";

interface Props {
  mails: readonly MailMetadata[];
  email: string;
}

// 数万件を一度に描画すると固まるため、段階的に表示件数を増やす
const PAGE_SIZE = 100;

const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });

export default function MailList({ mails, email }: Props) {
  const [visible, setVisible] = useState(PAGE_SIZE);

  if (mails.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
        {mails.slice(0, visible).map((mail) => (
          <li key={mail.id} className="p-3 flex flex-col gap-1 text-sm">
            <div className="flex justify-between gap-3 text-gray-500 dark:text-gray-400">
              <span className="truncate">{mail.from || "（送信元なし）"}</span>
              {mail.receivedAt && (
                <time dateTime={mail.receivedAt} className="shrink-0">
                  {dateFormat.format(new Date(mail.receivedAt))}
                </time>
              )}
            </div>
            <a
              href={gmailMessageUrl(mail.id, email)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-blue-700 dark:text-blue-300 hover:underline break-words"
            >
              {mail.subject || "（件名なし）"}
            </a>
            <p className="text-gray-600 dark:text-gray-300 line-clamp-2 break-words">
              {mail.snippet}
            </p>
          </li>
        ))}
      </ul>
      {mails.length > visible && (
        <button
          type="button"
          onClick={() => setVisible((v) => v + PAGE_SIZE)}
          className="py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
        >
          さらに表示（{visible} / {mails.length} 件を表示中）
        </button>
      )}
    </div>
  );
}

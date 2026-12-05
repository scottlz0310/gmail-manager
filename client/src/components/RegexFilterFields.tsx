import { useId } from "react";
import { MAIL_FIELD_LABELS, type MailField, type RegexFilter } from "../lib/mailFilter";

interface Props {
  value: RegexFilter;
  onChange: (value: RegexFilter) => void;
  error?: string;
  disabled?: boolean;
}

const FIELDS = Object.keys(MAIL_FIELD_LABELS) as MailField[];

export default function RegexFilterFields({ value, onChange, error, disabled }: Props) {
  const id = useId();
  const patternId = `${id}-pattern`;
  const errorId = `${id}-error`;

  const toggleField = (field: MailField, checked: boolean) => {
    const fields = checked ? [...value.fields, field] : value.fields.filter((f) => f !== field);
    onChange({ ...value, fields: FIELDS.filter((f) => fields.includes(f)) });
  };

  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-1.5">
        正規表現で絞り込む（任意）
      </legend>
      <label htmlFor={patternId} className="sr-only">
        正規表現パターン
      </label>
      <input
        id={patternId}
        type="text"
        value={value.pattern}
        onChange={(e) => onChange({ ...value, pattern: e.target.value })}
        placeholder="例: (請求書|領収書)\s*No\.\d+"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm font-mono bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 aria-[invalid=true]:border-red-500"
      />
      {error && (
        <p id={errorId} role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700 dark:text-gray-200">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={value.ignoreCase}
            onChange={(e) => onChange({ ...value, ignoreCase: e.target.checked })}
          />
          大文字・小文字を区別しない（i）
        </label>
        {FIELDS.map((field) => (
          <label key={field} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={value.fields.includes(field)}
              onChange={(e) => toggleField(field, e.target.checked)}
            />
            {MAIL_FIELD_LABELS[field]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

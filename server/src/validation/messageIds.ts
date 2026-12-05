// Gmail の message id は 16 進文字列だが、形式の変更に備えて英数字のみを許可する
const MESSAGE_ID_PATTERN = /^[0-9A-Za-z]+$/;

export type ParseMessageIdsResult = { ok: true; ids: string[] } | { ok: false; error: string };

export function parseMessageIds(
  value: unknown,
  maxCount = Number.POSITIVE_INFINITY
): ParseMessageIdsResult {
  if (!Array.isArray(value)) return { ok: false, error: "ids は配列で指定してください" };
  if (value.length === 0) return { ok: false, error: "ids が空です" };
  if (value.length > maxCount) {
    return { ok: false, error: `ids は ${maxCount} 件以下で指定してください` };
  }
  if (!value.every((id) => typeof id === "string" && MESSAGE_ID_PATTERN.test(id))) {
    return { ok: false, error: "ids に不正な message id が含まれています" };
  }
  return { ok: true, ids: value };
}

// Gmail の message id は 16 進文字列だが、形式の変更に備えて英数字のみを許可する
const MESSAGE_ID_PATTERN = /^[0-9A-Za-z]+$/;

export type ParseIdsRequestResult = { ok: true; ids: string[] } | { ok: false; error: string };

// 旧形式の query などが混在すると、送り手の意図と異なる ID を削除し得るため ids 以外のキーは拒否する
export function parseIdsRequest(
  body: unknown,
  maxCount = Number.POSITIVE_INFINITY
): ParseIdsRequestResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "リクエスト本文は { ids } のオブジェクトで指定してください" };
  }
  const unknownKeys = Object.keys(body).filter((key) => key !== "ids");
  if (unknownKeys.length > 0) {
    return { ok: false, error: `ids 以外のキーは指定できません: ${unknownKeys.join(", ")}` };
  }

  const { ids } = body as { ids?: unknown };
  if (!Array.isArray(ids)) return { ok: false, error: "ids は配列で指定してください" };
  if (ids.length === 0) return { ok: false, error: "ids が空です" };
  if (ids.length > maxCount) {
    return { ok: false, error: `ids は ${maxCount} 件以下で指定してください` };
  }
  if (!ids.every((id) => typeof id === "string" && MESSAGE_ID_PATTERN.test(id))) {
    return { ok: false, error: "ids に不正な message id が含まれています" };
  }
  return { ok: true, ids };
}

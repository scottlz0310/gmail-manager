export interface Me {
  loggedIn: boolean;
  email?: string;
}

export async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/auth/me", { credentials: "include" });
  return (await res.json()) as Me;
}

// 失敗時は画面に再試行を促すため、成否だけを返す
export async function logout(): Promise<boolean> {
  const res = await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
  return res.ok;
}

import { vi } from "vitest";

type Handler = (init?: RequestInit) => Response | Promise<Response>;

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

// URL ごとに応答を決める fetch のスタブ。未定義の URL はテストの想定漏れとして失敗させる
export function stubFetchRoutes(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const handler = routes[url];
    if (!handler) throw new Error(`想定外の fetch: ${url}`);
    return handler(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

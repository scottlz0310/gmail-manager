import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, stubFetchRoutes } from "./test/fetchRoutes";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("main", () => {
  it("index.html の #root にテーマ設定付きでアプリを描画する", async () => {
    stubFetchRoutes({ "/api/auth/me": () => jsonResponse({ loggedIn: false }) });
    document.body.innerHTML = '<div id="root"></div>';

    await import("./main");

    expect(await screen.findByRole("link", { name: /Google でログイン/ })).toBeInTheDocument();
  });
});

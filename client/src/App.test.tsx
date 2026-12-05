import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { ThemeProvider } from "./contexts/ThemeContext";
import { jsonResponse, stubFetchRoutes } from "./test/fetchRoutes";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App", () => {
  it.each([
    ["未ログイン", () => jsonResponse({ loggedIn: false })],
    [
      "ログイン状態を取得できない",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("%s → ログイン画面を表示する", async (_label, me) => {
    stubFetchRoutes({ "/api/auth/me": me });
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>
    );
    expect(screen.getByText("読み込み中...")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Google でログイン/ })).toHaveAttribute(
      "href",
      "/api/auth/google"
    );
  });

  it("ログイン中はダッシュボードを表示し、ログアウトでログイン画面に戻る", async () => {
    stubFetchRoutes({
      "/api/auth/me": () => jsonResponse({ loggedIn: true, email: "me@example.com" }),
      "/api/auth/logout": () => jsonResponse({ ok: true }),
    });
    render(
      <ThemeProvider>
        <App />
      </ThemeProvider>
    );
    expect(await screen.findByText("me@example.com")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "ログアウト" }));
    expect(await screen.findByRole("link", { name: /Google でログイン/ })).toBeInTheDocument();
  });
});

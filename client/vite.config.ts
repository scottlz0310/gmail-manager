import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      // テストが読み込まないファイルも分母に入れ、未テストの範囲を数値に出す
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/main.tsx", "src/vite-env.d.ts"],
      // Codecov で server/src と取り違えないよう、パスをリポジトリルート基準（client/src/...）で出す
      reporter: [
        "text",
        ["lcovonly", { projectRoot: fileURLToPath(new URL("..", import.meta.url)) }],
      ],
    },
  },
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
        // SSE のバッファリング無効化
        configure: (proxy) => {
          proxy.on("proxyReq", (_proxyReq, req) => {
            if (req.url?.includes("/stream")) {
              _proxyReq.setHeader("Accept", "text/event-stream");
            }
          });
        },
      },
    },
  },
});

import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/server.ts",
  fullyParallel: true,
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  outputDir: "node_modules/.cache/playwright",
  reporter: "line",
  // Set PLAYWRIGHT_CHANNEL= (empty) to use Playwright's own Chromium, for example in CI.
  use: { baseURL: "http://127.0.0.1:5199", channel: (process.env.PLAYWRIGHT_CHANNEL ?? "msedge") || undefined, locale: "id-ID" },
});

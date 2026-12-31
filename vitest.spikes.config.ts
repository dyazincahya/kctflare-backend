import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations("./spikes/migrations") } },
    }),
  ],
  test: { include: ["spikes/**/*.test.ts"], globalSetup: ["./spikes/smtp-server.ts"] },
}));

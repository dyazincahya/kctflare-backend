import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          APP_SECRET: "test-only-secret-with-more-than-32-characters",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    // Password hashing is slow by design, and CI machines have few cores.
    testTimeout: 30_000,
    // Pre-bundled because transforming their many small files one by one dominates the run time.
    // Leave Hono out: two copies of it do not share the symbols its helpers rely on.
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["better-auth", "better-auth/adapters/drizzle", "better-auth/api", "better-auth/plugins", "zod", "zod/locales", "drizzle-orm", "drizzle-orm/d1", "drizzle-orm/sqlite-core"],
          rolldownOptions: { external: [/^node:/, /^cloudflare:/] },
        },
      },
    },
  },
}));

import { z } from "@hono/zod-openapi";
import { createMiddleware } from "hono/factory";
import { HEALTH_PATH } from "../../platform/app";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { readSetting } from "./store";

const version = z.string().regex(/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/, "Tulis versi dengan format 1.2.3.");

function isNewer(a: string, b: string) {
  const [left, right] = [a.split(".").map(Number), b.split(".").map(Number)];
  const index = left.findIndex((part, position) => part !== right[position]);
  return index >= 0 && left[index]! > right[index]!;
}

const platformConfig = z
  .object({
    minimumVersion: version,
    latestVersion: version,
    storeUrl: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)], "Tautan harus diawali https://."),
  })
  .refine(({ minimumVersion, latestVersion }) => !isNewer(minimumVersion, latestVersion), {
    path: ["minimumVersion"],
    message: "Versi minimum tidak boleh lebih baru daripada versi terbaru.",
  });

export const appConfig = z.object({
  maintenance: z
    .object({ enabled: z.boolean(), message: z.string().trim().max(500) })
    .refine(({ enabled, message }) => !enabled || message, { path: ["message"], message: "Tulis pesan yang akan dibaca pengguna." }),
  android: platformConfig,
  ios: platformConfig,
});
export type AppConfig = z.infer<typeof appConfig>;

// 0.0.0 forces nobody to update until the admin sets real versions.
const NOT_SET = { minimumVersion: "0.0.0", latestVersion: "0.0.0", storeUrl: "" };
const DEFAULT: AppConfig = {
  maintenance: { enabled: false, message: "Aplikasi sedang dalam pemeliharaan. Coba lagi nanti." },
  android: NOT_SET,
  ios: NOT_SET,
};

export const APP_CONFIG_KEY = "app_config";
export const readAppConfig = (d1: D1Database) => readSetting(d1, APP_CONFIG_KEY, DEFAULT);

export const APP_CONFIG_PATH = "/api/v1/app-config";

/** Closes the mobile API. The app can still read its configuration, to learn why and for how long. */
export const maintenance = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.path !== HEALTH_PATH && c.req.path !== APP_CONFIG_PATH) {
    const { enabled, message } = (await readAppConfig(c.env.DB)).maintenance;
    if (enabled) throw new AppError(503, "MAINTENANCE", message);
  }
  await next();
});

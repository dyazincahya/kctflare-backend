import { createRoute, z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { errorResponse } from "../../platform/errors";
import { readJson } from "../../platform/validation";
import { APP_CONFIG_KEY, appConfig, readAppConfig } from "./app-config";
import { assertUsable, GOOGLE_KEY, googleSettings, readGoogle } from "./google";
import { saveSetting } from "./store";

/** Mounted inside the admin router, which already checked the session, role and password. */
export const settingsRoutes = createRouter();

settingsRoutes.get("/google", async (c) => c.json(await readGoogle(c.env.DB)));
settingsRoutes.put("/google", async (c) => {
  const input = await readJson(c, googleSettings);
  assertUsable(input);
  await saveSetting(c, GOOGLE_KEY, input, input.enabled ? "aktif" : "nonaktif");
  return c.json(input);
});

settingsRoutes.get("/app", async (c) => c.json(await readAppConfig(c.env.DB)));
settingsRoutes.put("/app", async (c) => {
  const input = await readJson(c, appConfig);
  await saveSetting(c, APP_CONFIG_KEY, input, `maintenance ${input.maintenance.enabled ? "aktif" : "nonaktif"}`);
  return c.json(input);
});

/** What the mobile app reads before anyone signs in. */
export const publicSettingsRoutes = createRouter();

const json = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });
const tooMany = { 429: errorResponse("Terlalu banyak request") };

publicSettingsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/app-config",
    tags: ["App"],
    summary: "Versi aplikasi dan status maintenance",
    description: "Tetap menjawab 200 saat maintenance. Aplikasi di bawah minimumVersion harus diperbarui sebelum dipakai.",
    request: { query: z.object({ platform: z.enum(["android", "ios"]) }) },
    responses: {
      200: json(
        "Konfigurasi untuk platform ini",
        z
          .object({
            minimumVersion: z.string().openapi({ example: "1.2.0" }),
            latestVersion: z.string().openapi({ example: "1.4.0" }),
            storeUrl: z.string().nullable(),
            maintenance: z.object({ enabled: z.boolean(), message: z.string().nullable() }),
          })
          .openapi("AppConfig"),
      ),
      400: errorResponse("Platform tidak dikenal"),
      ...tooMany,
    },
  }),
  async (c) => {
    const config = await readAppConfig(c.env.DB);
    const { minimumVersion, latestVersion, storeUrl } = config[c.req.valid("query").platform];
    const { enabled, message } = config.maintenance;
    return c.json({ minimumVersion, latestVersion, storeUrl: storeUrl || null, maintenance: { enabled, message: enabled ? message : null } }, 200);
  },
);

const clientId = z.string().nullable();
publicSettingsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/auth-methods",
    tags: ["App"],
    summary: "Metode login yang aktif",
    responses: {
      200: json(
        "Metode login",
        z
          .object({
            email: z.object({ enabled: z.boolean() }),
            google: z.object({ enabled: z.boolean(), webClientId: clientId, androidClientId: clientId, iosClientId: clientId }),
          })
          .openapi("AuthMethods"),
      ),
      ...tooMany,
      503: errorResponse("Maintenance"),
    },
  }),
  async (c) => {
    const { enabled, ...ids } = await readGoogle(c.env.DB);
    const shown = (value: string) => (enabled && value ? value : null);
    return c.json(
      {
        email: { enabled: true },
        google: { enabled, webClientId: shown(ids.webClientId), androidClientId: shown(ids.androidClientId), iosClientId: shown(ids.iosClientId) },
      },
      200,
    );
  },
);

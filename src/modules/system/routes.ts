import { createRoute, z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { appSecretProblem } from "../../platform/env";
import { AppError, errorResponse } from "../../platform/errors";
import { log } from "../../platform/log";

const health = createRoute({
  method: "get",
  path: "/health",
  tags: ["System"],
  summary: "Periksa kesiapan layanan",
  responses: {
    200: {
      description: "Layanan siap",
      content: { "application/json": { schema: z.object({ status: z.literal("ok") }).openapi("Health") } },
    },
    429: errorResponse("Terlalu banyak request"),
    503: errorResponse("Konfigurasi atau database belum siap"),
  },
});

export const systemRoutes = createRouter().openapi(health, async (c) => {
  const configuration = appSecretProblem(c.env.APP_SECRET);
  // Reads a real table, so a reachable database without migrations also counts as not ready.
  const database = await c.env.DB.prepare("SELECT 1 FROM user LIMIT 1").run().then(() => null, (error: unknown) => error);
  if (configuration || database) {
    log("error", "health_check_failed", { requestId: c.get("requestId"), configuration, database });
    throw new AppError(503, "SERVICE_UNAVAILABLE", "Layanan belum siap digunakan.");
  }
  return c.json({ status: "ok" as const }, 200);
});

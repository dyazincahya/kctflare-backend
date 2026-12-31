import { z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { readJson, readQuery } from "../../platform/validation";
import { accessInput, describeAccess, saveAccess } from "./access";
import { RANGES, readMetrics } from "./metrics";
import { readOverview } from "./overview";

/** Mounted inside the admin router, which already checked the session, role and password. */
export const monitoringRoutes = createRouter();

monitoringRoutes.get("/overview", async (c) => c.json(await readOverview(c.env.DB)));
monitoringRoutes.get("/metrics", async (c) => c.json(await readMetrics(c.env, readQuery(c, z.object({ range: z.enum(RANGES) })).range)));
monitoringRoutes.get("/settings/metrics", async (c) => c.json(await describeAccess(c.env.DB)));
monitoringRoutes.put("/settings/metrics", async (c) => c.json(await saveAccess(c, await readJson(c, accessInput))));

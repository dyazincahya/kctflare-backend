import type { Context } from "hono";
import type { AppEnv } from "./env";
import { log } from "./log";

/** Must match the dataset in wrangler.jsonc. It is also the table name in SQL. */
export const METRICS_DATASET = "kctflare_api";
/** Analytics Engine stores values by position, so existing positions must keep their meaning. */
export const COLUMN = { method: "blob1", route: "blob2", status: "double1", durationMs: "double2" } as const;

const MAX_INDEX_BYTES = 96;

/** `route` must be the pattern, never the URL: metrics may not contain IDs. */
export function recordRequest(c: Context<AppEnv>, route: string, durationMs: number) {
  try {
    c.env.METRICS.writeDataPoint({
      // Busy datasets are sampled per index, so a rarely used route keeps its own data.
      indexes: [route.slice(0, MAX_INDEX_BYTES)],
      blobs: [c.req.method, route],
      doubles: [c.res.status, durationMs],
    });
  } catch (error) {
    log("warn", "metric_not_recorded", { requestId: c.get("requestId"), error });
  }
}

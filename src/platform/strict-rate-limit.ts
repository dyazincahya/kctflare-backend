import type { Context } from "hono";
import type { AppEnv } from "./env";
import { AppError } from "./errors";

export interface Limit {
  max: number;
  windowSeconds: number;
}

/** Client address as a limiter key. An IPv6 customer controls a whole /64, so that is the unit. */
export function clientKey(c: Context<AppEnv>): string {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const groups = head.split(":");
  while (tail !== undefined && groups.length < 4) groups.push("0");
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export function tooManyRequests(c: Context<AppEnv>, retryAfterSeconds: number) {
  c.header("Retry-After", String(retryAfterSeconds));
  return new AppError(429, "RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.");
}

/**
 * Counts one attempt in D1 and throws 429 above the limit. One atomic statement, so the limit
 * holds across isolates and locations. Costs a write: use it for sensitive endpoints only.
 */
export async function enforceLimit(c: Context<AppEnv>, key: string, { max, windowSeconds }: Limit) {
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limit (key, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = iif(expires_at <= ?3, 1, count + 1),
       expires_at = iif(expires_at <= ?3, ?2, expires_at)
     RETURNING count, expires_at AS expiresAt`,
  )
    .bind(key, now + windowSeconds * 1000, now)
    .first<{ count: number; expiresAt: number }>();
  if (row && row.count > max) throw tooManyRequests(c, Math.max(1, Math.ceil((row.expiresAt - now) / 1000)));
}

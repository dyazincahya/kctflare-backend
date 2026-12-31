import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { setting } from "../../db/schema";
import type { AppEnv } from "../../platform/env";
import { auditEntry } from "../audit/service";

/** Other isolates follow a change within this time. The panel promises 60 seconds. */
const CACHE_MS = 30_000;
const cache = new Map<string, { value: unknown; expiresAt: number }>();

/** The value in the database right now, or undefined until the admin saves one. */
export async function readStored<T>(d1: D1Database, key: string): Promise<T | undefined> {
  const [row] = await drizzle(d1).select({ value: setting.value }).from(setting).where(eq(setting.key, key));
  return row?.value as T | undefined;
}

/** The stored value, or `fallback` until the admin saves one. Never put secrets here: values are cached. */
export async function readSetting<T>(d1: D1Database, key: string, fallback: T): Promise<T> {
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;
  const value = (await readStored<T>(d1, key)) ?? fallback;
  cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
}

export async function saveSetting(c: Context<AppEnv>, key: string, value: object, auditTarget: string) {
  const db = drizzle(c.env.DB);
  await db.batch([
    db.insert(setting).values({ key, value }).onConflictDoUpdate({ target: setting.key, set: { value, updatedAt: new Date() } }),
    auditEntry(c, `${key}.update`, auditTarget),
  ]);
  cache.delete(key);
}

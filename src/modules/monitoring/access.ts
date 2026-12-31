import type { Context } from "hono";
import { z } from "@hono/zod-openapi";
import { decrypt, encrypt } from "../../platform/crypto";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { readStored, saveSetting } from "../settings/store";
import { hasDataset, type MetricsAccess } from "./analytics";

const KEY = "metrics";
const TOKEN_CONTEXT = "setting:metrics:token";

interface Stored {
  accountId: string;
  encryptedToken: string;
}

export const accessInput = z.object({
  accountId: z.string().trim().toLowerCase().regex(/^[0-9a-f]{32}$/, "Account ID terdiri dari 32 karakter, angka dan huruf a sampai f."),
  /** Empty keeps the stored token. */
  token: z.string().trim().max(200).regex(/^[\w-]*$/, "API token hanya berisi huruf, angka, garis bawah, atau tanda hubung."),
});

const readRow = (d1: D1Database) => readStored<Stored>(d1, KEY);

/** What the panel may see. The token itself never leaves the server. */
export async function describeAccess(d1: D1Database) {
  const stored = await readRow(d1);
  return { accountId: stored?.accountId ?? "", hasToken: stored !== undefined };
}

export async function readAccess(env: Pick<Env, "DB" | "APP_SECRET">): Promise<MetricsAccess | null> {
  const stored = await readRow(env.DB);
  if (!stored) return null;
  const token = await decrypt(env.APP_SECRET, stored.encryptedToken, TOKEN_CONTEXT).catch(() => {
    throw new AppError(409, "METRICS_TOKEN_UNREADABLE", "API token tersimpan tidak dapat dibuka. Isi ulang di halaman Akses metrik.");
  });
  return { accountId: stored.accountId, token };
}

export async function saveAccess(c: Context<AppEnv>, { accountId, token: newToken }: z.infer<typeof accessInput>) {
  const token = newToken || (await readAccess(c.env))?.token;
  if (!token) throw new AppError(400, "TOKEN_REQUIRED", "API token wajib diisi.");
  // Tried before it is stored, so the panel never calls a wrong token connected.
  await hasDataset({ accountId, token });
  const value: Stored = { accountId, encryptedToken: await encrypt(c.env.APP_SECRET, token, TOKEN_CONTEXT) };
  await saveSetting(c, KEY, value, newToken ? "kredensial diganti" : "Account ID diganti");
  return { accountId, hasToken: true };
}

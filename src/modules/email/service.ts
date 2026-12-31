import { desc, eq, inArray, count, sql, asc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { emailAttempt, emailMessage, emailProvider } from "../../db/schema";
import { encrypt } from "../../platform/crypto";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { enforceLimit } from "../../platform/strict-rate-limit";
import { auditEntry } from "../audit/service";
import { listAccounts, type Account } from "./accounts";
import { attempt, credentialContext, fail, type Send } from "./delivery";

export const EMAIL_PAGE_SIZE = 20;
const TEST_SECONDS = 5 * 60;

export interface ProviderInput {
  type: "resend" | "smtp";
  name: string;
  fromName: string;
  fromAddress: string;
  enabled: boolean;
  dailyLimit: number | null;
  monthlyLimit: number | null;
  host: string;
  port: number;
  username: string;
  /** Empty keeps the stored one. */
  credential: string;
}

/** Everything except the credential, which never leaves the server. */
const toProvider = (account: Account) => ({
  id: account.id,
  type: account.type,
  name: account.name,
  fromName: account.fromName,
  fromAddress: account.fromAddress,
  enabled: account.enabled,
  dailyLimit: account.dailyLimit,
  monthlyLimit: account.monthlyLimit,
  host: account.host ?? "",
  port: account.port ?? 465,
  username: account.username ?? "",
  sentToday: account.sentToday,
  sentThisMonth: account.sentThisMonth,
  health: account.health,
  healthDetail: account.healthDetail,
  resumesAt: account.resumesAt?.toISOString(),
});

export const listProviders = async (d1: D1Database) => (await listAccounts(d1)).map(toProvider);

async function findAccount(d1: D1Database, id: string) {
  const account = (await listAccounts(d1)).find((item) => item.id === id);
  if (!account) throw new AppError(404, "NOT_FOUND", "Provider email tidak ditemukan.");
  return account;
}

/** Resend has no server fields. Dropping them keeps the stored row unambiguous. */
const columns = ({ credential: _, type, host, port, username, ...input }: ProviderInput) => ({
  ...input,
  type,
  ...(type === "smtp" ? { host, port, username } : { host: null, port: null, username: null }),
});

export async function createProvider(c: Context<AppEnv>, input: ProviderInput) {
  if (!input.credential) throw new AppError(400, "CREDENTIAL_REQUIRED", input.type === "smtp" ? "Password SMTP wajib diisi." : "API key wajib diisi.");
  const id = crypto.randomUUID();
  const db = drizzle(c.env.DB);
  await db.batch([
    db.insert(emailProvider).values({
      ...columns(input),
      id,
      position: sql`(SELECT coalesce(max(position), 0) + 1 FROM email_provider)`,
      encryptedCredential: await encrypt(c.env.APP_SECRET, input.credential, credentialContext(id)),
    }),
    auditEntry(c, "email_provider.create", input.name),
  ]);
  return toProvider(await findAccount(c.env.DB, id));
}

export async function updateProvider(c: Context<AppEnv>, id: string, input: ProviderInput) {
  const before = await findAccount(c.env.DB, id);
  if (input.type !== before.type) throw new AppError(400, "TYPE_FIXED", "Jenis provider tidak dapat diubah. Tambahkan provider baru.");
  // Otherwise a stored password could be read by pointing the account at another server.
  if (!input.credential && input.type === "smtp" && input.host !== before.host)
    throw new AppError(400, "CREDENTIAL_REQUIRED", "Isi ulang password SMTP karena host berubah.");

  // Saving means the admin dealt with the problem. A Resend quota does not end by editing the account.
  const [stored] = await drizzle(c.env.DB).select({ health: emailProvider.health }).from(emailProvider).where(eq(emailProvider.id, id));
  const keepsPause = input.type === "resend" && stored?.health === "quota_exhausted";
  const db = drizzle(c.env.DB);
  await db.batch([
    db
      .update(emailProvider)
      .set({
        ...columns(input),
        ...(input.credential && { encryptedCredential: await encrypt(c.env.APP_SECRET, input.credential, credentialContext(id)) }),
        ...(!keepsPause && { health: "healthy" as const, healthDetail: null, resumesAt: null, failureCount: 0 }),
      })
      .where(eq(emailProvider.id, id)),
    auditEntry(c, "email_provider.update", input.credential ? `${input.name} (kredensial diganti)` : input.name),
  ]);
  return toProvider(await findAccount(c.env.DB, id));
}

export async function deleteProvider(c: Context<AppEnv>, id: string) {
  const { name } = await findAccount(c.env.DB, id);
  const db = drizzle(c.env.DB);
  await db.batch([db.delete(emailProvider).where(eq(emailProvider.id, id)), auditEntry(c, "email_provider.delete", name)]);
}

export async function reorderProviders(c: Context<AppEnv>, ids: string[]) {
  const accounts = await listAccounts(c.env.DB);
  const ordered = ids.map((id) => accounts.find((account) => account.id === id));
  if (new Set(ids).size !== accounts.length || ids.length !== accounts.length || ordered.includes(undefined))
    throw new AppError(409, "PROVIDERS_CHANGED", "Daftar provider sudah berubah. Muat ulang halaman lalu urutkan lagi.");
  const db = drizzle(c.env.DB);
  await db.batch([
    auditEntry(c, "email_provider.reorder", ordered.map((account) => account!.name).join(", ")),
    ...ids.map((id, index) => db.update(emailProvider).set({ position: index + 1 }).where(eq(emailProvider.id, id))),
  ]);
}

/** Sends right away through this account only, also when it is disabled or paused. */
export async function sendTest(c: Context<AppEnv>, id: string, to: string, send?: Send) {
  await enforceLimit(c, `email-test:user:${c.get("auth")!.user.id}`, { max: 20, windowSeconds: 600 });
  const account = await findAccount(c.env.DB, id);
  const message = { id: crypto.randomUUID(), recipient: to, kind: "test" as const, expiresAt: Date.now() + TEST_SECONDS * 1000 };
  await drizzle(c.env.DB).insert(emailMessage).values({ ...message, expiresAt: new Date(message.expiresAt), status: "sending" });
  const result = await attempt(c.env, account, message, "", send);
  if (result?.outcome === "sent") return;
  await fail(c.env.DB, message.id);
  throw new AppError(422, "SEND_FAILED", `${result?.detail ?? "Batas kirim yang Anda tetapkan untuk provider ini sudah tercapai"}.`);
}

export async function listMessages(d1: D1Database, page: number) {
  const db = drizzle(d1);
  const [rows, [total]] = await db.batch([
    db
      .select()
      .from(emailMessage)
      .orderBy(desc(emailMessage.createdAt), desc(emailMessage.id))
      .limit(EMAIL_PAGE_SIZE)
      .offset((page - 1) * EMAIL_PAGE_SIZE),
    db.select({ value: count() }).from(emailMessage),
  ]);
  const attempts = rows.length
    ? await db.select().from(emailAttempt).where(inArray(emailAttempt.messageId, rows.map(({ id }) => id))).orderBy(asc(emailAttempt.createdAt))
    : [];
  return {
    items: rows.map((row) => ({
      id: row.id,
      to: row.recipient,
      kind: row.kind,
      status: status(row),
      createdAt: row.createdAt.toISOString(),
      attempts: attempts
        .filter(({ messageId }) => messageId === row.id)
        .map(({ providerName, outcome, detail, createdAt }) => ({ provider: providerName, ok: outcome === "sent", detail: detail ?? "", at: createdAt.toISOString() })),
    })),
    total: total!.value,
  };
}

/** An unfinished email whose time has passed will not be sent anymore. */
function status({ status, expiresAt }: typeof emailMessage.$inferSelect) {
  if (status === "sent" || status === "failed") return status;
  return expiresAt && expiresAt <= new Date() ? "failed" : "queued";
}

import { and, eq, gt, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { user, verification } from "../../db/schema";
import { decrypt, encrypt } from "../../platform/crypto";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { enforceLimit } from "../../platform/strict-rate-limit";
import { auditEntry } from "../audit/service";
import { sendOtp } from "../auth/otp-sender";
import { listAccounts } from "../email/accounts";
import { uniqueConflict } from "../users/conflict";

const CODE_SECONDS = 10 * 60;
const MAX_ATTEMPTS = 5;

/** One pending change per admin. The address and code are encrypted together, for this admin only. */
const pendingKey = (adminId: string) => `admin-email-change-${adminId}`;

function randomCode(): string {
  // Discards the uneven end of the range, so every code is equally likely.
  const [value] = crypto.getRandomValues(new Uint32Array(1)) as unknown as [number];
  return value < 4_294_000_000 ? String(value % 1_000_000).padStart(6, "0") : randomCode();
}

/** Sends a code to the new address. The account keeps its old address until the code comes back. */
export async function requestEmailChange(c: Context<AppEnv>, email: string) {
  const admin = c.get("auth")!.user;
  if (email === admin.email) throw new AppError(400, "EMAIL_UNCHANGED", "Ini sudah menjadi email akun Anda.");
  const db = drizzle(c.env.DB);
  const [taken] = await db.select({ id: user.id }).from(user).where(and(eq(user.email, email), ne(user.id, admin.id)));
  if (taken) throw new AppError(409, "EMAIL_TAKEN", "Email sudah dipakai akun lain.");
  if (!(await listAccounts(c.env.DB)).some(({ enabled, health }) => enabled && health === "healthy"))
    throw new AppError(409, "EMAIL_NOT_READY", "Belum ada provider email yang siap dipakai, jadi kode tidak bisa dikirim. Atur provider email dulu.");
  await enforceLimit(c, `admin-email:user:${admin.id}`, { max: 5, windowSeconds: 3600 });

  const code = randomCode();
  const identifier = pendingKey(admin.id);
  await db.batch([
    db.delete(verification).where(eq(verification.identifier, identifier)),
    db.insert(verification).values({
      id: crypto.randomUUID(),
      identifier,
      value: await encrypt(c.env.APP_SECRET, JSON.stringify({ email, code }), identifier),
      expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
    }),
  ]);
  await sendOtp(c.env, c.req.url, c.get("requestId"), { email, otp: code, type: "email-change" }, CODE_SECONDS);
}

export async function confirmEmailChange(c: Context<AppEnv>, code: string) {
  const { id } = c.get("auth")!.user;
  const identifier = pendingKey(id);
  const invalid = new AppError(400, "INVALID_OTP", "Kode salah atau sudah tidak berlaku. Minta kode baru.");
  const db = drizzle(c.env.DB);
  const [pending] = await db
    .select()
    .from(verification)
    .where(and(eq(verification.identifier, identifier), gt(verification.expiresAt, new Date())));
  if (!pending) throw invalid;
  // Counted per code. A new code starts over, and those are limited too.
  await enforceLimit(c, `admin-email-code:${pending.id}`, { max: MAX_ATTEMPTS, windowSeconds: CODE_SECONDS });
  const expected = JSON.parse(await decrypt(c.env.APP_SECRET, pending.value, identifier)) as { email: string; code: string };
  if (code !== expected.code) throw invalid;

  try {
    await db.batch([
      db.update(user).set({ email: expected.email, emailVerified: true }).where(eq(user.id, id)),
      db.delete(verification).where(eq(verification.identifier, identifier)),
      auditEntry(c, "account.email.update", expected.email),
    ]);
  } catch (error) {
    throw uniqueConflict(error);
  }
}

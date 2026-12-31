import { and, eq, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { account, session, user } from "../../db/schema";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { enforceLimit } from "../../platform/strict-rate-limit";
import { findPasswordHash } from "../account/service";
import { auditEntry } from "../audit/service";
import { createAuth } from "../auth/auth";
import { uniqueConflict } from "../users/conflict";

export async function changePassword(c: Context<AppEnv>, current: string, next: string) {
  const { user: admin, session: currentSession } = c.get("auth")!;
  await enforceLimit(c, `admin-password:user:${admin.id}`, { max: 10, windowSeconds: 600 });
  const { password } = await (await createAuth(c)).$context;
  const hash = await findPasswordHash(c.env.DB, admin.id);
  if (!hash || !(await password.verify({ hash, password: current })))
    throw new AppError(403, "INVALID_PASSWORD", "Password saat ini salah.");

  const db = drizzle(c.env.DB);
  await db.batch([
    db
      .update(account)
      .set({ password: await password.hash(next) })
      .where(and(eq(account.userId, admin.id), eq(account.providerId, "credential"))),
    db.update(user).set({ mustChangePassword: false }).where(eq(user.id, admin.id)),
    db.delete(session).where(and(eq(session.userId, admin.id), ne(session.id, currentSession.id))),
    auditEntry(c, "account.password.update", admin.username ?? admin.name),
  ]);
}

export async function updateAccount(c: Context<AppEnv>, input: { name: string; username: string }) {
  const db = drizzle(c.env.DB);
  try {
    await db.batch([
      db.update(user).set(input).where(eq(user.id, c.get("auth")!.user.id)),
      auditEntry(c, "account.update", input.username),
    ]);
  } catch (error) {
    throw uniqueConflict(error);
  }
}

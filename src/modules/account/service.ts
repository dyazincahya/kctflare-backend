import { and, desc, eq, gt, inArray, ne, notExists, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { account, emailMessage, session, user, verification } from "../../db/schema";

export async function findPasswordHash(d1: D1Database, userId: string) {
  const [row] = await drizzle(d1)
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
  return row?.password ?? null;
}

export const rename = (d1: D1Database, userId: string, name: string) =>
  drizzle(d1).update(user).set({ name }).where(eq(user.id, userId));

/** Leaves the token column out: a session list must never hand out other devices' tokens. */
export const listSessions = (d1: D1Database, userId: string) =>
  drizzle(d1)
    .select({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.createdAt));

/** Yields the revoked session, or nothing when the user has no such session. */
export const revokeSession = (d1: D1Database, userId: string, sessionId: string) =>
  drizzle(d1)
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)))
    .returning({ id: session.id });

export const revokeOtherSessions = (d1: D1Database, userId: string, currentSessionId: string) =>
  drizzle(d1).delete(session).where(and(eq(session.userId, userId), ne(session.id, currentSessionId)));

/**
 * True when this user is no admin, or another admin can still sign in. Put it in the WHERE of
 * every statement that deletes, demotes or bans, so simultaneous requests cannot both succeed.
 */
export const keepsActiveAdmin = (id: string) => sql`(${user.role} IS NOT 'admin' OR EXISTS (
  SELECT 1 FROM user AS other WHERE other.id <> ${id} AND other.role = 'admin' AND other.email_verified = 1
    AND (other.banned IS NOT 1 OR other.ban_expires <= ${Date.now()})
))`;

/**
 * Deletes the account with its sessions, sign-in methods, pending codes and email history.
 * Returns false for the last active admin.
 */
export async function deleteAccount(d1: D1Database, { id, email }: { id: string; email: string }) {
  const db = drizzle(d1);
  const accountIsGone = notExists(db.select({ id: user.id }).from(user).where(eq(user.id, id)));
  const [deleted] = await db.batch([
    db
      .delete(user)
      .where(and(eq(user.id, id), keepsActiveAdmin(id)))
      .returning({ id: user.id }),
    db
      .delete(verification)
      .where(and(inArray(verification.identifier, [`email-verification-otp-${email}`, `forget-password-otp-${email}`]), accountIsGone)),
    db.delete(emailMessage).where(and(eq(emailMessage.recipient, email), accountIsGone)),
  ]);
  return deleted.length > 0;
}

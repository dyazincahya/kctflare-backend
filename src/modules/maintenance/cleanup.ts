import { lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { auditLog, emailMessage, rateLimit, session, verification } from "../../db/schema";
import { log } from "../../platform/log";

const AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

const EMAIL_HISTORY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** Daily job: drops audit entries and email history past retention, and expired sign-in data. */
export async function cleanUp(d1: D1Database, now = new Date()) {
  const db = drizzle(d1);
  const results = await db.batch([
    db.delete(auditLog).where(lt(auditLog.createdAt, new Date(now.getTime() - AUDIT_RETENTION_MS))),
    db.delete(session).where(lt(session.expiresAt, now)),
    db.delete(verification).where(lt(verification.expiresAt, now)),
    // Their attempts go with them.
    db.delete(emailMessage).where(lt(emailMessage.createdAt, new Date(now.getTime() - EMAIL_HISTORY_RETENTION_MS))),
    db.delete(rateLimit).where(lt(rateLimit.expiresAt, now)),
  ]);
  const [audit, sessions, verifications, emails, rateLimits] = results.map(({ meta }) => meta.changes);
  log("info", "cleanup", { audit, sessions, verifications, emails, rateLimits });
}

import { and, count, eq, gte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { emailMessage, user } from "../../db/schema";
import { listAccounts } from "../email/accounts";
import { readAppConfig } from "../settings/app-config";
import { readGoogle } from "../settings/google";
import { describeAccess } from "./access";

const WEEK_MS = 7 * 86_400_000;

/** Reads D1 only, so it keeps working when metrics are not configured or Cloudflare's API is down. */
export async function readOverview(d1: D1Database) {
  const db = drizzle(d1);
  const weekAgo = new Date(Date.now() - WEEK_MS);
  const [[[users], [newUsers], [failedEmails]], accounts, google, app, metrics] = await Promise.all([
    db.batch([
      db.select({ value: count() }).from(user),
      db.select({ value: count() }).from(user).where(gte(user.createdAt, weekAgo)),
      db.select({ value: count() }).from(emailMessage).where(and(eq(emailMessage.status, "failed"), gte(emailMessage.createdAt, weekAgo))),
    ]),
    listAccounts(d1),
    readGoogle(d1),
    readAppConfig(d1),
    describeAccess(d1),
  ]);
  return {
    userCount: users!.value,
    newUsersThisWeek: newUsers!.value,
    failedEmails: failedEmails!.value,
    providers: accounts.map(({ id, name, enabled, health, healthDetail }) => ({ id, name, enabled, health, healthDetail })),
    googleEnabled: google.enabled,
    maintenanceEnabled: app.maintenance.enabled,
    metricsConfigured: metrics.hasToken,
  };
}

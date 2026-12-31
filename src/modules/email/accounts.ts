import { asc, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { emailProvider, emailUsage } from "../../db/schema";

type Row = typeof emailProvider.$inferSelect;

/** Quota periods follow UTC, like Resend's daily quota. */
export function periods(now: Date) {
  const day = now.toISOString().slice(0, 10);
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth()];
  return {
    day,
    month: day.slice(0, 7),
    nextDay: new Date(Date.UTC(year, month, now.getUTCDate() + 1)),
    nextMonth: new Date(Date.UTC(year, month + 1, 1)),
  };
}

export interface Account extends Omit<Row, "health" | "healthDetail" | "resumesAt"> {
  sentToday: number;
  sentThisMonth: number;
  /** The state right now: pauses that ended and reached limits are already applied. */
  health: Row["health"];
  healthDetail?: string;
  resumesAt?: Date;
}

/** Every account in priority order. An email may go through the enabled ones that are healthy. */
export async function listAccounts(d1: D1Database, now = new Date()): Promise<Account[]> {
  const db = drizzle(d1);
  const { day, month } = periods(now);
  const [rows, usage] = await db.batch([
    db.select().from(emailProvider).orderBy(asc(emailProvider.position), asc(emailProvider.id)),
    db.select().from(emailUsage).where(inArray(emailUsage.period, [day, month])),
  ]);
  const used = (id: string, period: string) => usage.find((item) => item.providerId === id && item.period === period)?.count ?? 0;
  const accounts = rows.map((row) => withHealth(row, used(row.id, day), used(row.id, month), now));

  // Resend forbids using several accounts to get around its quota, so one empty account pauses
  // them all. Limits set by the admin count too, because they usually mirror that quota.
  const exhausted = accounts
    .filter(({ type, health }) => type === "resend" && health === "quota_exhausted")
    .sort((a, b) => b.resumesAt!.getTime() - a.resumesAt!.getTime())[0];
  if (!exhausted) return accounts;
  return accounts.map((account) =>
    account.type === "resend" && account.health === "healthy"
      ? { ...account, health: "quota_exhausted", healthDetail: `Dilewati karena kuota ${exhausted.name} habis`, resumesAt: exhausted.resumesAt }
      : account,
  );
}

function withHealth({ health, healthDetail, resumesAt, ...row }: Row, sentToday: number, sentThisMonth: number, now: Date): Account {
  const account = { ...row, sentToday, sentThisMonth };
  const pauseEnded = resumesAt !== null && resumesAt <= now;
  if (health !== "healthy" && !pauseEnded)
    return { ...account, health, healthDetail: healthDetail ?? undefined, resumesAt: resumesAt ?? undefined };
  const { nextDay, nextMonth } = periods(now);
  if (row.monthlyLimit !== null && sentThisMonth >= row.monthlyLimit)
    return { ...account, health: "quota_exhausted", healthDetail: "Batas bulanan tercapai", resumesAt: nextMonth };
  if (row.dailyLimit !== null && sentToday >= row.dailyLimit)
    return { ...account, health: "quota_exhausted", healthDetail: "Batas harian tercapai", resumesAt: nextDay };
  return { ...account, health: "healthy" };
}

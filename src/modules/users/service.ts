import { and, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { account, session, user } from "../../db/schema";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { keepsActiveAdmin, listSessions, revokeOtherSessions, revokeSession } from "../account/service";
import { auditEntry, auditIfChanged } from "../audit/service";
import { createAuth } from "../auth/auth";
import { uniqueConflict } from "./conflict";
import { describeClient } from "./client";

export const USER_PAGE_SIZE = 20;

export type Role = "admin" | "user";
export type UserStatus = "active" | "unverified" | "banned";

const columns = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  emailVerified: user.emailVerified,
  banned: user.banned,
  banReason: user.banReason,
  banExpires: user.banExpires,
  createdAt: user.createdAt,
  // Plain text for the outer id: Drizzle drops the table name here, and "id" alone means account.id.
  providers: sql<string | null>`(SELECT group_concat(provider_id) FROM account WHERE account.user_id = "user"."id")`,
};

type Row = Pick<typeof user.$inferSelect, Exclude<keyof typeof columns, "providers">> & { providers: string | null };

function toUser(row: Row) {
  const banned = Boolean(row.banned) && (!row.banExpires || row.banExpires.getTime() > Date.now());
  const status: UserStatus = banned ? "banned" : row.emailVerified ? "active" : "unverified";
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: (row.role === "admin" ? "admin" : "user") as Role,
    status,
    loginMethods: (row.providers?.split(",") ?? []).map((provider) => (provider === "credential" ? "email" : provider)),
    createdAt: row.createdAt.toISOString(),
    ...(banned && { banReason: row.banReason ?? undefined, banExpiresAt: row.banExpires?.toISOString() }),
  };
}

function hasStatus(status: UserStatus): SQL {
  const banned = sql`(${user.banned} IS 1 AND (${user.banExpires} IS NULL OR ${user.banExpires} > ${Date.now()}))`;
  if (status === "banned") return banned;
  return sql`(NOT ${banned} AND ${user.emailVerified} = ${status === "active" ? 1 : 0})`;
}

export interface UserFilter {
  /** Part of the name or email. */
  search: string;
  role?: Role;
  status?: UserStatus;
  page: number;
}

export async function listUsers(d1: D1Database, { search, role, status, page }: UserFilter) {
  const db = drizzle(d1);
  const term = search.toLowerCase();
  const filter = and(
    // instr instead of LIKE: "%" and "_" from the admin stay ordinary characters.
    term ? sql`(instr(lower(${user.name}), ${term}) > 0 OR instr(${user.email}, ${term}) > 0)` : undefined,
    role && (role === "admin" ? eq(user.role, "admin") : sql`${user.role} IS NOT 'admin'`),
    status && hasStatus(status),
  );
  const [rows, [total]] = await db.batch([
    db
      .select(columns)
      .from(user)
      .where(filter)
      .orderBy(desc(user.createdAt), desc(user.id))
      .limit(USER_PAGE_SIZE)
      .offset((page - 1) * USER_PAGE_SIZE),
    db.select({ value: count() }).from(user).where(filter),
  ]);
  return { items: rows.map(toUser), total: total!.value };
}

export async function getUser(d1: D1Database, id: string) {
  const [row] = await drizzle(d1).select(columns).from(user).where(eq(user.id, id));
  if (!row) throw new AppError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");
  return toUser(row);
}

/** The admin vouches for the address, so the account can sign in without a code. */
export async function createUser(c: Context<AppEnv>, input: { name: string; email: string; role: Role; password: string }) {
  const { password, ...profile } = input;
  const context = await (await createAuth(c)).$context;
  const hash = await context.password.hash(password);
  const id = crypto.randomUUID();
  const db = drizzle(c.env.DB);
  try {
    await db.batch([
      db.insert(user).values({ ...profile, id, emailVerified: true }),
      db.insert(account).values({ id: crypto.randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash }),
      auditEntry(c, "user.create", withRole(profile.email, profile.role)),
    ]);
  } catch (error) {
    throw uniqueConflict(error);
  }
  return getUser(c.env.DB, id);
}

export async function updateUser(c: Context<AppEnv>, id: string, input: { name: string; role: Role }) {
  const before = await getUser(c.env.DB, id);
  const renamed = input.name !== before.name;
  const roleChanged = input.role !== before.role;
  if (!renamed && !roleChanged) return before;

  const db = drizzle(c.env.DB);
  const [updated] = await db.batch([
    db
      .update(user)
      .set(input)
      .where(and(eq(user.id, id), input.role === "admin" ? undefined : keepsActiveAdmin(id)))
      .returning({ id: user.id }),
    ...(renamed ? [auditIfChanged(c, "user.update", before.email)] : []),
    ...(roleChanged ? [auditIfChanged(c, "user.role.update", withRole(before.email, input.role))] : []),
  ]);
  if (!updated.length) await refuseLastAdmin(c.env.DB, id);
  return getUser(c.env.DB, id);
}

export async function banUser(c: Context<AppEnv>, id: string, { reason, expiresAt }: { reason: string; expiresAt: Date | null }) {
  const { email } = await getUser(c.env.DB, id);
  const db = drizzle(c.env.DB);
  const [updated] = await db.batch([
    db
      .update(user)
      .set({ banned: true, banReason: reason, banExpires: expiresAt })
      .where(and(eq(user.id, id), keepsActiveAdmin(id)))
      .returning({ id: user.id }),
    auditIfChanged(c, "user.ban", email),
    // Reads the stored flag, so a refused ban leaves the sessions alone.
    db.delete(session).where(inArray(session.userId, db.select({ id: user.id }).from(user).where(and(eq(user.id, id), eq(user.banned, true))))),
  ]);
  if (!updated.length) await refuseLastAdmin(c.env.DB, id);
  return getUser(c.env.DB, id);
}

export async function unbanUser(c: Context<AppEnv>, id: string) {
  const { email } = await getUser(c.env.DB, id);
  const db = drizzle(c.env.DB);
  await db.batch([
    db
      .update(user)
      .set({ banned: false, banReason: null, banExpires: null })
      .where(and(eq(user.id, id), eq(user.banned, true))),
    auditIfChanged(c, "user.unban", email),
  ]);
  return getUser(c.env.DB, id);
}

export async function listUserSessions(c: Context<AppEnv>, id: string) {
  await getUser(c.env.DB, id);
  const current = c.get("auth")!.session.id;
  return (await listSessions(c.env.DB, id)).map((item) => ({
    id: item.id,
    client: describeClient(item.userAgent),
    ipAddress: item.ipAddress ?? "",
    createdAt: item.createdAt.toISOString(),
    expiresAt: item.expiresAt.toISOString(),
    current: item.id === current,
  }));
}

export async function revokeUserSession(c: Context<AppEnv>, id: string, sessionId: string) {
  const { email } = await getUser(c.env.DB, id);
  const [revoked] = await drizzle(c.env.DB).batch([
    revokeSession(c.env.DB, id, sessionId),
    auditIfChanged(c, "user.session.revoke", email),
  ]);
  if (!revoked.length) throw new AppError(404, "NOT_FOUND", "Sesi tidak ditemukan.");
}

/** Keeps the session making this request, so admins can sign out their own other devices. */
export async function revokeUserSessions(c: Context<AppEnv>, id: string) {
  const { email } = await getUser(c.env.DB, id);
  await drizzle(c.env.DB).batch([
    revokeOtherSessions(c.env.DB, id, c.get("auth")!.session.id),
    auditIfChanged(c, "user.sessions.revoke", email),
  ]);
}

const withRole = (email: string, role: Role) => `${email} (${role})`;

/** For a guarded change that matched nothing: the user is gone (404) or is the last active admin. */
async function refuseLastAdmin(d1: D1Database, id: string): Promise<never> {
  await getUser(d1, id);
  throw new AppError(409, "LAST_ADMIN", "Ini admin aktif terakhir. Jadikan pengguna lain admin terlebih dahulu.");
}

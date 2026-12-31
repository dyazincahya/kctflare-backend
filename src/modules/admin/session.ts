import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { user } from "../../db/schema";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { clientKey, enforceLimit } from "../../platform/strict-rate-limit";
import { createAuth } from "../auth/auth";
import { ADMIN_COOKIE, ADMIN_SESSION_SECONDS, requireUser } from "../auth/session";
import { PLACEHOLDER_DOMAIN } from "../email/queue";

const NO_SUCH_ACCOUNT = `nobody@nowhere${PLACEHOLDER_DOMAIN}`;

const COOKIE = { path: "/", secure: true, httpOnly: true, sameSite: "Strict" } as const;

/** Rejects changes sent by another site. Browsers set these headers themselves, pages cannot forge them. */
export const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  const safe = c.req.method === "GET" || c.req.method === "HEAD";
  if (!safe && c.req.header("sec-fetch-site") !== "same-origin" && c.req.header("origin") !== new URL(c.req.url).origin)
    throw new AppError(403, "CROSS_SITE_REQUEST", "Request harus berasal dari panel admin.");
  await next();
});

export const requireAdmin = createMiddleware<AppEnv>((c, next) =>
  requireUser(c, async () => {
    if (c.get("auth")!.user.role !== "admin") throw new AppError(403, "FORBIDDEN", "Akun ini tidak punya akses admin.");
    await next();
  }),
);

export const requireOwnPassword = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("auth")!.user.mustChangePassword)
    throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "Ganti password bawaan sebelum memakai panel.");
  await next();
});

export async function findAdmin(d1: D1Database, where: { login: string } | { id: string }) {
  // Usernames cannot contain "@". Admins promoted from ordinary users only have an email.
  const match = "id" in where ? eq(user.id, where.id) : eq(where.login.includes("@") ? user.email : user.username, where.login);
  const [row] = await drizzle(d1)
    .select({ id: user.id, name: user.name, username: user.username, email: user.email, mustChangePassword: user.mustChangePassword })
    .from(user)
    .where(and(match, eq(user.role, "admin")));
  return row && { ...row, username: row.username ?? "", emailIsPlaceholder: row.email.endsWith(PLACEHOLDER_DOMAIN) };
}

/** `login` is the admin's username or email. */
export async function signIn(c: Context<AppEnv>, login: string, password: string) {
  // Tight per address. Loose per account, or anyone could keep the owner of "admin" locked out.
  await enforceLimit(c, `admin-session:ip:${clientKey(c)}`, { max: 10, windowSeconds: 600 });
  await enforceLimit(c, `admin-session:username:${login}`, { max: 100, windowSeconds: 600 });

  const admin = await findAdmin(c.env.DB, { login });
  const headers = new Headers();
  for (const name of ["user-agent", "cf-connecting-ip"]) headers.set(name, c.req.header(name) ?? "");
  const { headers: result } = await (await createAuth(c)).api
    .signInEmail({
      // An unknown username still goes through password hashing, so timing does not reveal it.
      body: { email: admin?.email ?? NO_SUCH_ACCOUNT, password },
      headers,
      returnHeaders: true,
    })
    .catch((error: { statusCode?: number; body?: { code?: string } }) => {
      if (error.body?.code === "BANNED_USER") throw new AppError(403, "ACCOUNT_BLOCKED", "Akun ini diblokir.");
      if (error.statusCode === 401 || error.statusCode === 403)
        throw new AppError(401, "INVALID_CREDENTIALS", "Username, email, atau password salah.");
      throw error;
    });
  setCookie(c, ADMIN_COOKIE, result.get("set-auth-token")!, { ...COOKIE, maxAge: ADMIN_SESSION_SECONDS });
  return admin!;
}

export async function signOut(c: Context<AppEnv>) {
  const session = c.get("auth")?.session;
  if (session) await c.env.DB.prepare("DELETE FROM session WHERE id = ?").bind(session.id).run();
  deleteCookie(c, ADMIN_COOKIE, COOKIE);
}

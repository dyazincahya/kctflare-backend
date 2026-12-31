import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { createAuth } from "./auth";

/** The __Host- prefix makes browsers refuse the cookie unless it is Secure and set by this exact host. */
export const ADMIN_COOKIE = "__Host-kct_admin";
export const ADMIN_SESSION_SECONDS = 7 * 24 * 60 * 60;

/** Each area accepts one kind of credential. A cookie on the mobile API would open it to CSRF. */
function credential(c: Context<AppEnv>) {
  if (c.req.path.startsWith("/api/v1/")) return c.req.header("authorization");
  if (!c.req.path.startsWith("/api/admin/")) return undefined;
  const token = getCookie(c, ADMIN_COOKIE);
  return token && `Bearer ${token}`;
}

/** Attaches the user of a valid credential. Never rejects: public endpoints stay reachable. */
export const identify = createMiddleware<AppEnv>(async (c, next) => {
  const authorization = credential(c);
  if (authorization) {
    const auth = await (await createAuth(c)).api.getSession({ headers: new Headers({ authorization }) });
    if (auth && !isBanned(auth.user) && !isTooOldForPanel(c, auth.session)) c.set("auth", auth);
  }
  await next();
});

const isBanned = ({ banned, banExpires }: { banned?: boolean | null; banExpires?: Date | null }) =>
  Boolean(banned) && (!banExpires || banExpires.getTime() > Date.now());

const isTooOldForPanel = (c: Context<AppEnv>, { createdAt }: { createdAt: Date }) =>
  c.req.path.startsWith("/api/admin/") && Date.now() - createdAt.getTime() > ADMIN_SESSION_SECONDS * 1000;

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("auth")) throw new AppError(401, "UNAUTHORIZED", "Sesi tidak valid atau sudah berakhir. Silakan login lagi.");
  await next();
});

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createRouter } from "../../platform/app";
import type { AppEnv } from "../../platform/env";
import { AppError } from "../../platform/errors";
import { clientKey, enforceLimit, type Limit } from "../../platform/strict-rate-limit";
import { readJson } from "../../platform/validation";
import { acceptedClientIds, readGoogle } from "../settings/google";
import { createAuth } from "./auth";
import { displayName, email } from "./fields";
import { currentPassword, newPassword } from "./password";

const otp = z.string().regex(/^\d{6}$/);

const minutes = (count: number) => count * 60;
// Address limits are loose because mobile carriers share addresses. Account limits stop targeted guessing.
const GUESSING = { ip: { max: 50, windowSeconds: minutes(10) }, account: { max: 10, windowSeconds: minutes(10) } };
const SENDING = { ip: { max: 30, windowSeconds: minutes(60) }, account: { max: 5, windowSeconds: minutes(60) } };

interface AuthRoute {
  body?: z.ZodType<{ email: string }>;
  limits?: { ip: Limit; account: Limit };
}

/**
 * The only library endpoints reachable from outside. Everything else it registers, including
 * /admin/*, passwordless sign-in and /list-sessions (which returns tokens), answers 404.
 */
const ROUTES: Record<string, AuthRoute> = {
  "/sign-up/email": { body: z.object({ name: displayName, email, password: newPassword }), limits: SENDING },
  "/sign-in/email": { body: z.object({ email, password: currentPassword }), limits: GUESSING },
  "/sign-out": {},
  "/email-otp/send-verification-otp": {
    body: z.object({ email }).transform((body) => ({ ...body, type: "email-verification" })),
    limits: SENDING,
  },
  "/email-otp/verify-email": { body: z.object({ email, otp }), limits: GUESSING },
  "/email-otp/request-password-reset": { body: z.object({ email }), limits: SENDING },
  "/email-otp/reset-password": { body: z.object({ email, otp, password: newPassword }), limits: GUESSING },
};

const INVALID_OTP = { status: 400, code: "INVALID_OTP", message: "Kode salah atau sudah tidak berlaku. Minta kode baru." } as const;
const ERRORS: Record<string, { status: ContentfulStatusCode; code: string; message: string }> = {
  INVALID_EMAIL_OR_PASSWORD: { status: 401, code: "INVALID_CREDENTIALS", message: "Email atau password salah." },
  EMAIL_NOT_VERIFIED: { status: 403, code: "EMAIL_NOT_VERIFIED", message: "Email belum diverifikasi." },
  BANNED_USER: { status: 403, code: "ACCOUNT_BLOCKED", message: "Akun ini diblokir." },
  INVALID_TOKEN: { status: 401, code: "INVALID_GOOGLE_TOKEN", message: "Login Google gagal. Coba lagi." },
  GOOGLE_EMAIL_NOT_VERIFIED: { status: 403, code: "GOOGLE_EMAIL_NOT_VERIFIED", message: "Email akun Google ini belum diverifikasi." },
  // The caller proved to own the address at Google, so this reveals nothing to strangers. Signing up
  // again matters: it replaces a password that someone else may have chosen.
  OAUTH_LINK_ERROR: { status: 409, code: "ACCOUNT_NOT_LINKED", message: "Pendaftaran dengan email ini belum selesai. Daftar lagi dengan email dan password baru, lalu masukkan kodenya." },
  // One answer for all four: the differences would reveal whether an account exists.
  INVALID_OTP,
  OTP_EXPIRED: INVALID_OTP,
  TOO_MANY_ATTEMPTS: INVALID_OTP,
  USER_NOT_FOUND: INVALID_OTP,
};

async function toAppError(response: Response): Promise<Error> {
  const { code = "" } = (await response.json().catch(() => ({}))) as { code?: string };
  if (response.status >= 500) return new Error(`Auth library failed: ${response.status} ${code}`);
  const known = ERRORS[code];
  return known
    ? new AppError(known.status, known.code, known.message)
    : new AppError(response.status as ContentfulStatusCode, code || "BAD_REQUEST", "Request tidak dapat diproses.");
}

async function hashed(value: string) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("base64url");
}

async function forward(c: Context<AppEnv>, path: string, { body: schema, limits }: AuthRoute) {
  if (limits) await enforceLimit(c, `${path}:ip:${clientKey(c)}`, limits.ip);
  const body = schema && (await readJson(c, schema));
  if (limits && body) await enforceLimit(c, `${path}:account:${await hashed(body.email)}`, limits.account);
  return callLibrary(c, path, body);
}

async function callLibrary(c: Context<AppEnv>, path: string, body: object | undefined, googleClientIds?: string[]) {
  // Cookies are left out on purpose: these endpoints authenticate with a Bearer token only.
  const headers = new Headers({ "content-type": "application/json" });
  for (const name of ["authorization", "user-agent", "cf-connecting-ip"]) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }
  const auth = await createAuth(c, googleClientIds);
  const response = await auth.handler(new Request(new URL(`/api/auth${path}`, c.req.url), { method: "POST", headers, body: JSON.stringify(body ?? {}) }));
  if (!response.ok) throw await toAppError(response);
  return response;
}

const profile = z.object({ id: z.string(), name: z.string(), email: z.string() });

async function signedIn(c: Context<AppEnv>, response: Response) {
  const { user } = z.object({ user: profile }).parse(await response.json());
  // The signed token from the header. The one in the library's body is unsigned and not accepted.
  return c.json({ token: response.headers.get("set-auth-token"), user });
}

export const authRoutes = createRouter();

authRoutes.post("/sign-in/google", async (c) => {
  await enforceLimit(c, `/sign-in/google:ip:${clientKey(c)}`, GUESSING.ip);
  const { idToken: token, nonce } = await readJson(c, z.object({ idToken: z.string().min(1).max(8192), nonce: z.string().min(1).max(256).optional() }));
  const clientIds = acceptedClientIds(await readGoogle(c.env.DB));
  if (!clientIds.length) throw new AppError(403, "GOOGLE_DISABLED", "Login Google sedang tidak tersedia. Login dengan email.");
  return signedIn(c, await callLibrary(c, "/sign-in/social", { provider: "google", idToken: { token, nonce } }, clientIds));
});

for (const [path, route] of Object.entries(ROUTES)) {
  authRoutes.post(path, async (c) => {
    const response = await forward(c, path, route);
    if (path !== "/sign-in/email") return c.json({ success: true });
    return signedIn(c, response);
  });
}

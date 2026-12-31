import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, bearer, emailOTP } from "better-auth/plugins";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import * as schema from "../../db/schema";
import { deriveAuthSecret } from "../../platform/crypto";
import type { AppEnv } from "../../platform/env";
import { log } from "../../platform/log";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password";
import { sendOtp, type OtpMessage } from "./otp-sender";

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const SESSION_REFRESH_SECONDS = 24 * 60 * 60;
const OTP_SECONDS = 10 * 60;
const OTP_ATTEMPTS = 3;

/** Google ID tokens stay valid for an hour. They are only checked, so a copy of the database never holds one. */
const withoutTokens = async <T extends object>(account: T) => ({ data: { ...account, idToken: null, accessToken: null, refreshToken: null } });

/**
 * Created per request because bindings and provider settings are only known at runtime.
 * Google works only where its accepted client IDs are passed in.
 */
export async function createAuth(c: Context<AppEnv>, googleClientIds: string[] = []) {
  const requestId = c.get("requestId");
  const db = drizzle(c.env.DB, { schema });
  const deliver = (message: OtpMessage) => sendOtp(c.env, c.req.url, requestId, message, OTP_SECONDS);

  const auth = betterAuth({
    baseURL: new URL(c.req.url).origin,
    secret: await deriveAuthSecret(c.env.APP_SECRET),
    database: drizzleAdapter(db, { provider: "sqlite", schema, transaction: false }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      revokeSessionsOnPasswordReset: true,
      // Someone may have registered this address earlier without owning it. Until the address is
      // verified the latest sign-up wins, so the earlier person's password cannot stay active.
      onExistingUserSignUp: async ({ user }, request) => {
        const { name, password } = (await request!.json()) as { name: string; password: string };
        const hash = await (await auth.$context).password.hash(password);
        const { user: users, account } = schema;
        const unverified = and(eq(users.id, user.id), eq(users.emailVerified, false), eq(users.role, "user"));
        await db.batch([
          db
            .update(account)
            .set({ password: hash })
            .where(and(eq(account.providerId, "credential"), inArray(account.userId, db.select({ id: users.id }).from(users).where(unverified)))),
          db.update(users).set({ name }).where(unverified),
        ]);
      },
    },
    socialProviders: googleClientIds.length
      ? {
          google: {
            clientId: googleClientIds,
            // Runs after the token is verified and before anything is stored. An account for an
            // unproven address would stay linked when the real owner registers later.
            mapProfileToUser: ({ email_verified }) => {
              if (email_verified !== true) throw new APIError("FORBIDDEN", { code: "GOOGLE_EMAIL_NOT_VERIFIED" });
              return {};
            },
          },
        }
      : {},
    databaseHooks: { account: { create: { before: withoutTokens }, update: { before: withoutTokens } } },
    user: {
      additionalFields: {
        username: { type: "string", required: false, input: false },
        mustChangePassword: { type: "boolean", required: false, input: false },
      },
    },
    session: { expiresIn: SESSION_SECONDS, updateAge: SESSION_REFRESH_SECONDS },
    // Limits are enforced by the routes, per address and per account.
    rateLimit: { enabled: false },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // Sending after the response keeps its timing equal for registered and unknown addresses.
      backgroundTasks: { handler: (promise) => c.executionCtx.waitUntil(promise) },
    },
    // Unexpected errors reach our own handler. The library would print them with bound query values.
    onAPIError: { throw: true },
    logger: { level: "error", log: (_level, message, ...details) => log("error", "auth_library", { requestId, message, details }) },
    plugins: [
      admin(),
      // The database holds unsigned tokens. Requiring the signature makes a leaked copy useless.
      bearer({ requireSignature: true }),
      emailOTP({
        expiresIn: OTP_SECONDS,
        allowedAttempts: OTP_ATTEMPTS,
        storeOTP: "encrypted",
        sendVerificationOnSignUp: true,
        sendVerificationOTP: deliver,
      }),
    ],
  });
  return auth;
}

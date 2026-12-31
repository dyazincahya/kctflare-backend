import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth";
import { admin, bearer, emailOTP, username } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./auth-schema";

export function createAuth(db: D1Database, googleClientIds: string[]) {
  return betterAuth({
    baseURL: "https://example.com",
    secret: "spike-only-secret-spike-only-secret",
    database: drizzleAdapter(drizzle(db, { schema }), { provider: "sqlite", schema, transaction: false }),
    emailAndPassword: { enabled: true },
    socialProviders: googleClientIds.length ? { google: { clientId: googleClientIds } } : {},
    plugins: [admin(), bearer(), username(), emailOTP({ async sendVerificationOTP() {} })],
  });
}

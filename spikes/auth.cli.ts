import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, bearer, emailOTP, username } from "better-auth/plugins";

export const auth = betterAuth({
  database: drizzleAdapter({}, { provider: "sqlite" }),
  emailAndPassword: { enabled: true },
  plugins: [admin(), bearer(), username(), emailOTP({ async sendVerificationOTP() {} })],
});

import type { AppEnv } from "../../platform/env";
import { log } from "../../platform/log";
import { queueEmail } from "../email/queue";
import type { EmailKind } from "../email/templates";

const LOCAL_ADDRESS = /^(localhost|(127|10)(\.\d+){3}|192\.168(\.\d+){2})$/;

const KINDS: Record<string, EmailKind> = { "forget-password": "password_reset", "email-change": "email_change" };

export interface OtpMessage {
  email: string;
  otp: string;
  type: string;
}

/** Queues the code. Local development also prints it, so signing up works without an email account. */
export async function sendOtp(env: AppEnv["Bindings"], requestUrl: string, requestId: string, message: OtpMessage, lifetimeSeconds: number) {
  if (env.LOCAL_OTP_LOG === "true" && LOCAL_ADDRESS.test(new URL(requestUrl).hostname))
    console.info(`[local] ${message.type} code for ${message.email}: ${message.otp}`);
  try {
    await queueEmail(env, {
      to: message.email,
      kind: KINDS[message.type] ?? "verification",
      code: message.otp,
      expiresAt: new Date(Date.now() + lifetimeSeconds * 1000),
    });
  } catch (error) {
    log("error", "email_not_queued", { requestId, error });
  }
}

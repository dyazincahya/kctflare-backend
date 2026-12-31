export interface OutgoingEmail {
  /** ID of the email_message row. Stable across retries. */
  id: string;
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
}

/**
 * What a provider did with one email. `detail` is shown in the panel, so it is always our own
 * wording: a server's reply could repeat credentials or the message.
 */
export type SendResult = { detail: string } & (
  | { outcome: "sent" | "auth_failed" | "recipient_rejected" | "unavailable" | "unknown" }
  | { outcome: "quota_exhausted"; period: "day" | "month" }
  | { outcome: "rate_limited"; retryAfterSeconds: number }
);
export type Outcome = SendResult["outcome"];

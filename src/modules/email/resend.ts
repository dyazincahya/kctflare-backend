import type { OutgoingEmail, SendResult } from "./types";

const TIMEOUT_MS = 20_000;

const sender = ({ name, address }: OutgoingEmail["from"]) => {
  if (!name) return address;
  return `${/^[\p{L}\p{N} ]+$/u.test(name) ? name : `"${name}"`} <${address}>`;
};

export async function sendResend(apiKey: string, email: OutgoingEmail): Promise<SendResult> {
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "user-agent": "kctflare-backend",
        // Resend answers a repeated key without sending again, for 24 hours.
        "idempotency-key": email.id,
      },
      body: JSON.stringify({ from: sender(email.from), to: [email.to], subject: email.subject, text: email.text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // The request may have arrived before the connection broke.
    return { outcome: "unknown", detail: "Resend tidak menjawab, hasil tidak pasti" };
  }
  if (response.ok) {
    await response.body?.cancel();
    return { outcome: "sent", detail: "Terkirim" };
  }
  const { name = "", message = "" } = ((await response.json().catch(() => null)) ?? {}) as { name?: string; message?: string };
  return explain(response, name, message);
}

/** Error names: https://resend.com/docs/api-reference/errors */
function explain({ status, headers }: Response, name: string, message: string): SendResult {
  if (name === "daily_quota_exceeded") return { outcome: "quota_exhausted", period: "day", detail: "Kuota harian habis" };
  if (name === "monthly_quota_exceeded") return { outcome: "quota_exhausted", period: "month", detail: "Kuota bulanan habis" };
  if (status === 429 || name === "concurrent_idempotent_requests")
    return { outcome: "rate_limited", retryAfterSeconds: retryAfter(headers), detail: "Resend meminta jeda" };
  // This key was already used for an email with another sender or text, so one may have been sent.
  if (name === "invalid_idempotent_request") return { outcome: "unknown", detail: "Email ini pernah diterima Resend, hasil tidak pasti" };
  if (status === 403 && name === "validation_error")
    return { outcome: "auth_failed", detail: "Domain alamat pengirim belum diverifikasi di Resend" };
  if (status === 401 || status === 403) return { outcome: "auth_failed", detail: "API key ditolak Resend" };
  if (status >= 500) return { outcome: "unavailable", detail: `Resend sedang bermasalah (${status})` };
  if (message.includes("`from`")) return { outcome: "auth_failed", detail: "Alamat pengirim ditolak Resend" };
  // Concerns this email only. Blaming the account would let one odd address stop everyone's email.
  return { outcome: "recipient_rejected", detail: `Email ditolak Resend (${status})` };
}

function retryAfter(headers: Headers) {
  const seconds = Number(headers.get("retry-after"));
  return Number.isFinite(seconds) ? Math.min(Math.max(Math.ceil(seconds), 1), 300) : 1;
}

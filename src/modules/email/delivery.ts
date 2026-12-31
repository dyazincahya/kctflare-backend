import { decrypt } from "../../platform/crypto";
import { log } from "../../platform/log";
import { listAccounts, periods, type Account } from "./accounts";
import { sendResend } from "./resend";
import { sendSmtp } from "./smtp";
import { render, type EmailKind } from "./templates";
import type { OutgoingEmail, SendResult } from "./types";

/** Longer than one attempt can take. Renewed before each attempt. */
const LEASE_MS = 2 * 60_000;
/** An unclear result may mean the email arrived, so it is repeated once at most. */
const MAX_UNCLEAR = 2;

export const credentialContext = (providerId: string) => `email_provider:${providerId}:credential`;

type Secrets = Pick<Env, "DB" | "APP_SECRET">;
export type Send = (account: Account, credential: string, email: OutgoingEmail) => Promise<SendResult>;

const sendVia: Send = (account, credential, email) =>
  account.type === "resend"
    ? sendResend(credential, email)
    : sendSmtp({ host: account.host!, port: account.port as 465 | 587, username: account.username!, password: credential }, email);

interface Claimed {
  id: string;
  recipient: string;
  kind: EmailKind;
  expiresAt: number;
}

/**
 * Sends one queued email, moving on to the next account when one cannot. Returns null when
 * nothing is left to do, or the number of seconds after which to call it again.
 */
export async function deliver(env: Secrets, id: string, code: string, run: number, send: Send = sendVia): Promise<number | null> {
  const now = Date.now();
  // Conditional, so a task that is delivered twice at once sends only once.
  const claimed = await env.DB.prepare(
    `UPDATE email_message SET status = 'sending', lease_expires_at = ?2, updated_at = ?3
     WHERE id = ?1 AND (status = 'queued' OR (status = 'sending' AND lease_expires_at <= ?3))
     RETURNING id, recipient, kind, expires_at AS expiresAt`,
  )
    .bind(id, now + LEASE_MS, now)
    .first<Claimed>();
  if (!claimed) {
    const lease = await env.DB.prepare("SELECT lease_expires_at AS at FROM email_message WHERE id = ? AND status = 'sending'").bind(id).first<number>("at");
    return lease === null ? null : Math.max(1, Math.ceil((lease - now) / 1000));
  }

  const waitOrFail = async (seconds: number) => {
    if (Date.now() + seconds * 1000 >= claimed.expiresAt) return fail(env.DB, id);
    await env.DB.prepare("UPDATE email_message SET status = 'queued', lease_expires_at = NULL WHERE id = ? AND status = 'sending'").bind(id).run();
    return seconds;
  };
  // 10, 20, 40, 80, then every 160 seconds: about seven tries before a code expires.
  const backoff = 10 * 2 ** Math.min(run - 1, 4);

  const tried = new Set<string>();
  for (;;) {
    if (Date.now() >= claimed.expiresAt || (await countUnclear(env.DB, id)) >= MAX_UNCLEAR) return fail(env.DB, id);
    const account = (await listAccounts(env.DB)).find((item) => item.enabled && item.health === "healthy" && !tried.has(item.id));
    if (!account) {
      log("warn", "email_no_provider", { messageId: id });
      return waitOrFail(backoff);
    }
    tried.add(account.id);
    const result = await attempt(env, account, claimed, code, send);
    if (!result) continue;
    if (result.outcome === "sent" || result.outcome === "recipient_rejected") return null;
    if (result.outcome === "rate_limited") return waitOrFail(result.retryAfterSeconds);
    if (result.outcome === "unknown") return (await countUnclear(env.DB, id)) >= MAX_UNCLEAR ? fail(env.DB, id) : waitOrFail(backoff);
  }
}

const countUnclear = async (d1: D1Database, id: string) =>
  (await d1.prepare("SELECT count(*) AS n FROM email_attempt WHERE message_id = ? AND outcome = 'unknown'").bind(id).first<number>("n")) ?? 0;

/** Final, whatever state the task was in. An email known to be sent stays sent. */
export async function fail(d1: D1Database, id: string): Promise<null> {
  log("error", "email_failed", { messageId: id });
  await d1
    .prepare("UPDATE email_message SET status = 'failed', lease_expires_at = NULL, updated_at = ? WHERE id = ? AND status <> 'sent'")
    .bind(Date.now(), id)
    .run();
  return null;
}

/**
 * One attempt through one account, recorded in the history. Returns null without sending when
 * the account's own limit was reached in the meantime.
 */
export async function attempt(env: Secrets, account: Account, message: Claimed, code: string, send: Send = sendVia): Promise<SendResult | null> {
  const attemptId = crypto.randomUUID();
  const usedPeriods = periods(new Date());
  if (!(await reserve(env.DB, attemptId, account, message.id, usedPeriods))) return null;

  let result: SendResult;
  const credential = await decrypt(env.APP_SECRET, account.encryptedCredential, credentialContext(account.id)).catch(() => null);
  if (credential === null) result = { outcome: "auth_failed", detail: "Kredensial tersimpan tidak dapat dibuka. Isi ulang kredensial" };
  else
    result = await send(account, credential, {
      id: message.id,
      from: { name: account.fromName, address: account.fromAddress },
      to: message.recipient,
      ...render(message.kind, code),
    });
  await settle(env.DB, attemptId, account, message, usedPeriods, result);
  log(result.outcome === "sent" ? "info" : "warn", "email_attempt", { messageId: message.id, providerId: account.id, outcome: result.outcome });
  return result;
}

type UsedPeriods = Pick<ReturnType<typeof periods>, "day" | "month">;

/**
 * Counts the email against the account's limits and records the attempt, in one transaction.
 * The attempt starts as "unknown": if this Worker dies while sending, that is what it stays.
 */
async function reserve(d1: D1Database, attemptId: string, account: Account, messageId: string, { day, month }: UsedPeriods) {
  const now = Date.now();
  const results = await d1.batch([
    d1.prepare("INSERT OR IGNORE INTO email_usage (provider_id, period, count) SELECT id, ?2, 0 FROM email_provider WHERE id = ?1").bind(account.id, day),
    d1.prepare("INSERT OR IGNORE INTO email_usage (provider_id, period, count) SELECT id, ?2, 0 FROM email_provider WHERE id = ?1").bind(account.id, month),
    d1
      .prepare(
        `UPDATE email_usage SET count = count + 1 WHERE provider_id = ?1 AND period IN (?2, ?3) AND NOT EXISTS (
           SELECT 1 FROM email_provider AS p JOIN email_usage AS used ON used.provider_id = p.id
           WHERE p.id = ?1 AND ((used.period = ?2 AND used.count >= p.daily_limit) OR (used.period = ?3 AND used.count >= p.monthly_limit)))`,
      )
      .bind(account.id, day, month),
    d1
      .prepare(
        `INSERT INTO email_attempt (id, message_id, provider_id, provider_name, outcome, detail, created_at)
         SELECT ?1, ?2, ?3, ?4, 'unknown', 'Pengiriman terputus, hasil tidak pasti', ?5 WHERE changes() > 0`,
      )
      .bind(attemptId, messageId, account.id, account.name, now),
    d1.prepare("UPDATE email_message SET lease_expires_at = ? WHERE id = ? AND status = 'sending'").bind(now + LEASE_MS, messageId),
  ]);
  return results[3]!.meta.changes > 0;
}

async function settle(d1: D1Database, attemptId: string, account: Account, message: Claimed, { day, month }: UsedPeriods, result: SendResult) {
  const now = new Date();
  const { outcome, detail } = result;
  const statements = [d1.prepare("UPDATE email_attempt SET outcome = ?, detail = ? WHERE id = ?").bind(outcome, detail, attemptId)];

  if (outcome === "sent" || outcome === "recipient_rejected")
    statements.push(
      d1
        .prepare("UPDATE email_message SET status = ?, lease_expires_at = NULL, updated_at = ? WHERE id = ?")
        .bind(outcome === "sent" ? "sent" : "failed", now.getTime(), message.id),
    );
  if (outcome !== "sent" && outcome !== "unknown")
    statements.push(
      d1.prepare("UPDATE email_usage SET count = max(count - 1, 0) WHERE provider_id = ? AND period IN (?, ?)").bind(account.id, day, month),
    );

  const pause = (health: Account["health"], resumesAt: Date | null) =>
    d1
      .prepare("UPDATE email_provider SET health = ?, health_detail = ?, resumes_at = ? WHERE id = ?")
      .bind(health, detail, resumesAt?.getTime() ?? null, account.id);
  if (outcome === "quota_exhausted") {
    const { nextDay, nextMonth } = periods(now);
    statements.push(pause("quota_exhausted", result.period === "day" ? nextDay : nextMonth));
  } else if (outcome === "auth_failed") {
    statements.push(pause("needs_attention", null));
  } else if (outcome === "unavailable") {
    // 1, 2, 4, 8, then 15 minutes. Emails failing at the same moment count as one failure.
    statements.push(
      d1
        .prepare(
          `UPDATE email_provider SET health = 'cooling_down', health_detail = ?2, failure_count = failure_count + 1,
             resumes_at = ?3 + min(60000 << min(failure_count, 4), 900000)
           WHERE id = ?1 AND (health = 'healthy' OR resumes_at <= ?3)`,
        )
        .bind(account.id, detail, now.getTime()),
    );
  } else if (outcome === "sent") {
    // A pause that is still running was set by a newer result. Only a test by the admin ends it early.
    statements.push(
      d1
        .prepare(
          `UPDATE email_provider SET health = 'healthy', health_detail = NULL, resumes_at = NULL, failure_count = 0
           WHERE id = ?1 AND (health <> 'healthy' OR failure_count > 0) AND (resumes_at <= ?2 OR ?3 = 'test')`,
        )
        .bind(account.id, now.getTime(), message.kind),
    );
  }
  await d1.batch(statements);
}

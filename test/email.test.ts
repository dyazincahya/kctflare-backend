import { createMessageBatch, createExecutionContext, getQueueResult } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { listAccounts, periods } from "../src/modules/email/accounts";
import { deliver, type Send } from "../src/modules/email/delivery";
import { consumeEmails, queueEmail, type EmailTask } from "../src/modules/email/queue";
import { sendResend } from "../src/modules/email/resend";
import type { SendResult } from "../src/modules/email/types";
import { bearer, call, captureLogs, migrate, queue, queued } from "./helpers";

const SECRET = "re_kunci-sangat-rahasia";
const HOUR = 3_600_000;
let logs: ReturnType<typeof captureLogs>;
let cookie: string;
let address = 0;
let from: Record<string, string>;

const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();
const api = (method: string, path: string, body?: unknown) =>
  call(method, `/api/admin${path}`, body, { ...from, origin: "http://localhost", cookie });
const providers = async () => (await api("GET", "/email/providers")).body as any[];

const resend = { type: "resend", name: "Resend A", fromName: "KCT", fromAddress: "noreply@example.com", enabled: true, dailyLimit: null, monthlyLimit: null, host: "", port: 465, username: "", credential: SECRET };
const smtp = { ...resend, type: "smtp", name: "SMTP A", host: "smtp.example.com", username: "kct" };
const add = async (input: object) => {
  const reply = await api("POST", "/email/providers", input);
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};

const SENT: SendResult = { outcome: "sent", detail: "Terkirim" };
/** Answers per account name and remembers which accounts were used. */
function sender(answers: Record<string, SendResult> = {}) {
  const used: string[] = [];
  const send: Send = async ({ name }) => {
    used.push(name);
    return answers[name] ?? SENT;
  };
  return { used, send };
}
async function message(expiresAt = Date.now() + 10 * 60_000) {
  const id = crypto.randomUUID();
  await run("INSERT INTO email_message (id, recipient, kind, expires_at) VALUES (?, 'budi@example.com', 'verification', ?)", id, expiresAt);
  return id;
}
const go = (id: string, send: Send, attempt = 1) => deliver(env, id, "123456", attempt, send);
const statusOf = (id: string) => env.DB.prepare("SELECT status FROM email_message WHERE id = ?").bind(id).first("status");

beforeAll(migrate);
beforeEach(async () => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `192.0.2.${++address}` };
  queued.length = 0;
  for (const table of ["email_message", "email_provider", "audit_log", "rate_limit", "session"]) await run(`DELETE FROM ${table}`);
  await run("DELETE FROM user WHERE id <> 'installed-admin'");
  await run("UPDATE user SET must_change_password = 0");
  const reply = await call("POST", "/api/admin/session", { username: "admin", password: "admin123" }, { ...from, origin: "http://localhost" });
  cookie = reply.headers.get("set-cookie")!.split(";")[0]!;
});
afterEach(() => vi.restoreAllMocks());

describe("accounts", () => {
  it("keeps several accounts in order and never reveals a credential", async () => {
    const ids = [await add(resend), await add(smtp), await add({ ...smtp, name: "SMTP B", port: 587 })];
    expect((await providers()).map(({ name }) => name)).toEqual(["Resend A", "SMTP A", "SMTP B"]);
    expect((await providers())[1]).toEqual({
      id: ids[1], type: "smtp", name: "SMTP A", fromName: "KCT", fromAddress: "noreply@example.com", enabled: true, dailyLimit: null, monthlyLimit: null,
      host: "smtp.example.com", port: 465, username: "kct", sentToday: 0, sentThisMonth: 0, health: "healthy",
    });
    const replies = [
      await api("GET", "/email/providers"),
      await api("PUT", `/email/providers/${ids[0]}`, { ...resend, credential: "re_pengganti-rahasia" }),
      await api("PUT", `/email/providers/${ids[0]}`, { ...resend, fromAddress: "salah", credential: SECRET }),
      await api("GET", "/audit-log"),
    ];
    const visible = JSON.stringify([replies.map(({ body }) => body), (await env.DB.prepare("SELECT * FROM audit_log").all()).results, (await env.DB.prepare("SELECT * FROM email_provider").all()).results]) + logs.text();
    expect(visible).not.toMatch(/rahasia/);
    expect(visible).toContain("Resend A (kredensial diganti)");

    expect((await api("PUT", "/email/providers/order", { ids: [ids[2], ids[0], ids[1]] })).status).toBe(204);
    expect((await providers()).map(({ name }) => name)).toEqual(["SMTP B", "Resend A", "SMTP A"]);
    for (const wrong of [[ids[0]], [ids[0], ids[0], ids[1]], [ids[0], ids[1], "x"]])
      expect((await api("PUT", "/email/providers/order", { ids: wrong })).body.error.code).toBe("PROVIDERS_CHANGED");
    expect((await api("DELETE", `/email/providers/${ids[0]}`)).status).toBe(204);
    expect(await providers()).toHaveLength(2);
  });

  it("keeps the stored credential when left empty, but not for another server", async () => {
    const id = await add(smtp);
    const stored = () => env.DB.prepare("SELECT encrypted_credential AS c FROM email_provider WHERE id = ?").bind(id).first("c");
    const before = await stored();
    expect((await api("PUT", `/email/providers/${id}`, { ...smtp, name: "Baru", credential: "" })).body.name).toBe("Baru");
    expect(await stored()).toBe(before);
    expect((await api("PUT", `/email/providers/${id}`, { ...smtp, host: "evil.example.com", credential: "" })).body.error.code).toBe("CREDENTIAL_REQUIRED");
    expect(await stored()).toBe(before);
    expect((await api("PUT", `/email/providers/${id}`, resend)).body.error.code).toBe("TYPE_FIXED");
  });

  it("rejects unsupported and unsafe input", async () => {
    const reply = await api("POST", "/email/providers", { ...smtp, port: 25 });
    expect(reply).toMatchObject({ status: 400, body: { error: { fields: [{ path: "port", message: expect.stringContaining("465 atau 587") }] } } });
    for (const change of [{ host: "http://x" }, { host: "a b" }, { fromName: "KCT\r\nBcc: x@example.com" }, { fromName: "KCT <x>" }, { fromAddress: "x" }, { dailyLimit: 0 }, { credential: "" }, { credential: "a\nb" }, { type: "sendmail" }])
      expect((await api("POST", "/email/providers", { ...smtp, ...change })).status).toBe(400);
    expect(await providers()).toEqual([]);
    expect((await api("PUT", "/email/providers/tidak-ada", smtp)).status).toBe(404);
  });
});

describe("Resend", () => {
  const email = { id: "m1", from: { name: "KCT", address: "noreply@example.com" }, to: "budi@example.com", subject: "S", text: "T" };
  const answer = (status: number, name: string, message = "", headers = {}) =>
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ name, message }, { status, headers }));

  it.each([
    [429, "daily_quota_exceeded", "", { outcome: "quota_exhausted", period: "day" }],
    [429, "monthly_quota_exceeded", "", { outcome: "quota_exhausted", period: "month" }],
    [429, "rate_limit_exceeded", "", { outcome: "rate_limited", retryAfterSeconds: 7 }],
    [409, "concurrent_idempotent_requests", "", { outcome: "rate_limited" }],
    [409, "invalid_idempotent_request", "", { outcome: "unknown" }],
    [401, "validation_error", "API key is invalid", { outcome: "auth_failed" }],
    [403, "suspended_api_key", "", { outcome: "auth_failed" }],
    [403, "validation_error", "The `x.com` domain is not verified.", { outcome: "auth_failed", detail: expect.stringContaining("Domain") }],
    [422, "validation_error", "Invalid `from` field.", { outcome: "auth_failed" }],
    [422, "validation_error", "Invalid `to` field.", { outcome: "recipient_rejected" }],
    [500, "application_error", "", { outcome: "unavailable" }],
    [503, "service_unavailable", "", { outcome: "unavailable" }],
  ])("%i %s", async (status, name, message, expected) => {
    answer(status, name, message, { "retry-after": "7" });
    expect(await sendResend(SECRET, email)).toMatchObject(expected);
  });

  it("sends with a duplicate-safe key, and is unsure when the connection breaks", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ id: "x" }));
    expect((await sendResend(SECRET, email)).outcome).toBe("sent");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init!.headers).toMatchObject({ "idempotency-key": "m1", authorization: `Bearer ${SECRET}` });
    expect(JSON.parse(init!.body as string)).toEqual({ from: "KCT <noreply@example.com>", to: ["budi@example.com"], subject: "S", text: "T" });
    fetch.mockRejectedValue(new Error("Network connection lost"));
    expect((await sendResend(SECRET, email)).outcome).toBe("unknown");
  });
});

describe("decision table", () => {
  const health = async (name: string) => (await listAccounts(env.DB)).find((account) => account.name === name)!;
  const both = async () => [await add(smtp), await add({ ...smtp, name: "SMTP B" })];
  const { nextDay, nextMonth } = periods(new Date());

  it.each([["day", nextDay], ["month", nextMonth]] as const)("quota_exhausted (%s): next account, paused until the period ends", async (period, resumesAt) => {
    await both();
    const { used, send } = sender({ "SMTP A": { outcome: "quota_exhausted", period, detail: "habis" } });
    const id = await message();
    expect(await go(id, send)).toBeNull();
    expect(used).toEqual(["SMTP A", "SMTP B"]);
    expect(await health("SMTP A")).toMatchObject({ health: "quota_exhausted", resumesAt, sentToday: 0 });
    await go(await message(), send);
    expect(used).toEqual(["SMTP A", "SMTP B", "SMTP B"]);
    expect((await listAccounts(env.DB, resumesAt)).map((account) => account.health)).toEqual(["healthy", "healthy"]);
  });

  it("rate_limited: waits, then the same account", async () => {
    await both();
    const answers: Record<string, SendResult> = { "SMTP A": { outcome: "rate_limited", retryAfterSeconds: 7, detail: "jeda" } };
    const { used, send } = sender(answers);
    const id = await message();
    expect(await go(id, send)).toBe(7);
    expect([await statusOf(id), (await health("SMTP A")).health]).toEqual(["queued", "healthy"]);
    answers["SMTP A"] = SENT;
    expect(await go(id, send, 2)).toBeNull();
    expect(used).toEqual(["SMTP A", "SMTP A"]);
  });

  it("auth_failed: next account, skipped until repaired", async () => {
    const [id] = await both();
    const { used, send } = sender({ "SMTP A": { outcome: "auth_failed", detail: "ditolak" } });
    await go(await message(), send);
    await go(await message(), send);
    expect(used).toEqual(["SMTP A", "SMTP B", "SMTP B"]);
    expect(await health("SMTP A")).toMatchObject({ health: "needs_attention", healthDetail: "ditolak" });
    expect((await api("PUT", `/email/providers/${id}`, smtp)).body.health).toBe("healthy");
  });

  it("unavailable: next account, with growing pauses", async () => {
    await both();
    const { used, send } = sender({ "SMTP A": { outcome: "unavailable", detail: "gangguan" } });
    for (const minutes of [1, 2, 4, 8, 15, 15]) {
      const before = Date.now();
      await go(await message(), send);
      const { resumesAt } = await health("SMTP A");
      expect(Math.round((resumesAt!.getTime() - before) / 60_000)).toBe(minutes);
      await run("UPDATE email_provider SET resumes_at = ? WHERE resumes_at IS NOT NULL", Date.now() - 1);
    }
    expect(used).toHaveLength(12);
    await go(await message(), sender().send);
    expect(await env.DB.prepare("SELECT failure_count AS n FROM email_provider WHERE name = 'SMTP A'").first("n")).toBe(0);
  });

  it("recipient_rejected: fails at once and leaves the account alone", async () => {
    await both();
    const { used, send } = sender({ "SMTP A": { outcome: "recipient_rejected", detail: "ditolak" } });
    const id = await message();
    expect(await go(id, send)).toBeNull();
    expect([used, await statusOf(id)]).toEqual([["SMTP A"], "failed"]);
    expect(await health("SMTP A")).toMatchObject({ health: "healthy", sentToday: 0 });
  });

  it("unknown: one more try at most, and it stays counted", async () => {
    await both();
    const { used, send } = sender({ "SMTP A": { outcome: "unknown", detail: "?" } });
    const id = await message();
    expect(await go(id, send)).toBe(10);
    expect(await go(id, send, 2)).toBeNull();
    expect([used, await statusOf(id)]).toEqual([["SMTP A", "SMTP A"], "failed"]);
    expect(await health("SMTP A")).toMatchObject({ health: "healthy", sentToday: 2 });
  });

  it("treats a Worker that died while sending as unknown", async () => {
    await both();
    const id = await message();
    const dying: Send = async () => { throw new Error("killed"); };
    await expect(go(id, dying)).rejects.toThrow("killed");
    // The lease still belongs to the first run.
    expect(await go(id, sender().send)).toBeGreaterThan(100);
    await run("UPDATE email_message SET lease_expires_at = 1 WHERE id = ?", id);
    await expect(go(id, dying)).rejects.toThrow("killed");
    await run("UPDATE email_message SET lease_expires_at = 1 WHERE id = ?", id);
    const { used, send } = sender();
    expect(await go(id, send)).toBeNull();
    expect([used, await statusOf(id)]).toEqual([[], "failed"]);
  });

  it("marks an account whose credential cannot be decrypted", async () => {
    await both();
    await run("UPDATE email_provider SET encrypted_credential = (SELECT encrypted_credential FROM email_provider WHERE name = 'SMTP B') WHERE name = 'SMTP A'");
    const { used, send } = sender();
    await go(await message(), send);
    expect(used).toEqual(["SMTP B"]);
    expect((await health("SMTP A")).health).toBe("needs_attention");
  });
});

describe("limits", () => {
  it("moves on when the admin's limit is reached and never exceeds it at once", async () => {
    await add({ ...smtp, dailyLimit: 3 });
    await add({ ...smtp, name: "SMTP B", monthlyLimit: 4 });
    const { used, send } = sender();
    const ids = await Promise.all(Array.from({ length: 10 }, () => message()));
    const waits = await Promise.all(ids.map((id) => go(id, send)));
    expect([used.filter((name) => name === "SMTP A").length, used.length]).toEqual([3, 7]);
    expect(waits.filter((wait) => wait === 10)).toHaveLength(3);
    expect(await providers()).toMatchObject([
      { sentToday: 3, health: "quota_exhausted", healthDetail: "Batas harian tercapai", resumesAt: periods(new Date()).nextDay.toISOString() },
      { sentThisMonth: 4, health: "quota_exhausted", healthDetail: "Batas bulanan tercapai" },
    ]);
  });

  it("skips disabled accounts", async () => {
    await add({ ...smtp, enabled: false });
    await add({ ...smtp, name: "SMTP B" });
    const { used, send } = sender();
    await go(await message(), send);
    expect(used).toEqual(["SMTP B"]);
  });

  it("does not use a second Resend account when one runs out", async () => {
    const id = await add(resend);
    await add({ ...resend, name: "Resend B" });
    await add(smtp);
    const { used, send } = sender({ "Resend A": { outcome: "quota_exhausted", period: "day", detail: "Kuota harian habis" } });
    await go(await message(), send);
    await go(await message(), send);
    expect(used).toEqual(["Resend A", "SMTP A", "SMTP A"]);
    expect((await providers())[1]).toMatchObject({ health: "quota_exhausted", healthDetail: "Dilewati karena kuota Resend A habis" });

    // Neither editing nor disabling the empty account opens the others.
    await api("PUT", `/email/providers/${id}`, { ...resend, enabled: false, credential: "re_lain" });
    await go(await message(), send);
    expect(used.at(-1)).toBe("SMTP A");
    expect((await listAccounts(env.DB, new Date(Date.now() + 24 * HOUR)))[1]!.health).toBe("healthy");
  });

  it("applies the same rule to a limit the admin set on Resend", async () => {
    await add({ ...resend, dailyLimit: 1 });
    await add({ ...resend, name: "Resend B" });
    await add(smtp);
    const { used, send } = sender();
    for (let i = 0; i < 3; i++) await go(await message(), send);
    expect(used).toEqual(["Resend A", "SMTP A", "SMTP A"]);
  });

  it("may use another Resend account for problems other than quota", async () => {
    await add(resend);
    await add({ ...resend, name: "Resend B" });
    const { used, send } = sender({ "Resend A": { outcome: "auth_failed", detail: "ditolak" } });
    await go(await message(), send);
    expect(used).toEqual(["Resend A", "Resend B"]);
  });
});

describe("queue", () => {
  const consume = async (tasks: EmailTask[], send?: Send, { queueName = "kctflare-email", attempts = 1 } = {}) => {
    const batch = createMessageBatch<EmailTask>(queueName, tasks.map((body, index) => ({ id: String(index), timestamp: new Date(), attempts, body })));
    const retries = batch.messages.map((item) => vi.spyOn(item, "retry"));
    await consumeEmails(batch, env, send);
    const delays = retries.flatMap(({ mock }) => mock.calls.map(([options]) => options?.delaySeconds));
    return { ...(await getQueueResult(batch, createExecutionContext())), delays };
  };
  const enqueue = (expiresAt = new Date(Date.now() + 10 * 60_000)) =>
    queueEmail({ ...env, EMAIL_QUEUE: queue }, { to: "budi@example.com", kind: "verification", code: "654321", expiresAt });

  it("sends once when a task arrives twice, at once or later", async () => {
    await add(smtp);
    await enqueue();
    const { used, send } = sender();
    const [task] = queued;
    const result = await consume([task!, task!], send);
    expect(result.explicitAcks.length + result.retryMessages.length).toBe(2);
    expect((await consume([task!], send)).explicitAcks).toEqual(["0"]);
    expect(used).toEqual(["SMTP A"]);
  });

  it("waits longer each time without a usable account, then gives up before the code expires", async () => {
    await enqueue();
    const { send } = sender();
    const waits = [];
    for (let attempts = 1; attempts <= 6; attempts++) waits.push((await consume(queued, send, { attempts })).delays[0]);
    expect(waits).toEqual([10, 20, 40, 80, 160, 160]);
    await run("UPDATE email_message SET expires_at = ?", Date.now() + 100_000);
    expect((await consume(queued, send, { attempts: 7 })).explicitAcks).toEqual(["0"]);
    expect(await statusOf(queued[0]!.id)).toBe("failed");
  });

  it("does not send an expired code", async () => {
    await add(smtp);
    await enqueue(new Date(Date.now() - 1));
    const { used, send } = sender();
    expect((await consume(queued, send)).explicitAcks).toEqual(["0"]);
    expect(used).toEqual([]);
  });

  it("marks dead-lettered emails as failed, but not ones that were sent", async () => {
    await add(smtp);
    await enqueue();
    await enqueue();
    await consume([queued[0]!], sender().send);
    expect((await consume(queued, undefined, { queueName: "kctflare-email-dlq" })).explicitAcks).toHaveLength(2);
    expect([await statusOf(queued[0]!.id), await statusOf(queued[1]!.id)]).toEqual(["sent", "failed"]);
  });

  it("keeps one broken task from blocking the others", async () => {
    await add(smtp);
    await enqueue();
    const { used, send } = sender();
    const result = await consume([{ id: "x", code: "rusak" }, queued[0]!], send);
    expect([result.retryMessages.map(({ msgId }) => msgId), result.explicitAcks, used]).toEqual([["0"], ["1"], ["SMTP A"]]);
  });
});

describe("one-time codes and history", () => {
  /** Runs the queued tasks and returns the text of the last email. */
  async function deliverQueued() {
    let text = "";
    const batch = createMessageBatch<EmailTask>("kctflare-email", queued.map((body, index) => ({ id: String(index), timestamp: new Date(), attempts: 1, body })));
    await consumeEmails(batch, env, async (account, credential, email) => {
      expect(credential).toBe(SECRET);
      text = `${email.to}|${email.subject}|${email.text}`;
      return account.name === "Resend A" ? { outcome: "quota_exhausted", period: "day", detail: "Kuota harian habis" } : SENT;
    });
    queued.length = 0;
    return text;
  }

  it("registers, verifies and resets a password with codes from the email", async () => {
    await add(resend);
    await add(smtp);
    const post = (path: string, body: object) => call("POST", `/api/auth${path}`, body, from);
    await post("/sign-up/email", { name: "Budi", email: "budi@example.com", password: "password-budi" });
    expect(queued).toHaveLength(1);
    const mail = await deliverQueued();
    expect(mail).toContain("budi@example.com|Kode verifikasi email Anda|");
    const otp = /\d{6}/.exec(mail)![0];
    expect((await post("/email-otp/verify-email", { email: "budi@example.com", otp })).status).toBe(200);

    await post("/email-otp/request-password-reset", { email: "budi@example.com" });
    const reset = await deliverQueued();
    expect(reset).toContain("Kode reset password Anda");
    const code = /\d{6}/.exec(reset)![0];
    expect((await post("/email-otp/reset-password", { email: "budi@example.com", otp: code, password: "password-lain" })).status).toBe(200);
    const { body } = await post("/sign-in/email", { email: "budi@example.com", password: "password-lain" });
    expect((await call("GET", "/api/v1/me", undefined, { ...from, ...bearer(body.token) })).status).toBe(200);

    const history = (await api("GET", "/email/messages")).body;
    expect(history).toMatchObject({
      total: 2,
      items: [
        { to: "budi@example.com", kind: "password_reset", status: "sent", attempts: [{ provider: "SMTP A", ok: true }] },
        { kind: "verification", status: "sent", attempts: [{ provider: "Resend A", ok: false, detail: "Kuota harian habis" }, { provider: "SMTP A", ok: true, detail: "Terkirim" }] },
      ],
    });
    const stored = JSON.stringify([history, (await env.DB.prepare("SELECT * FROM email_message").all()).results, (await env.DB.prepare("SELECT * FROM email_attempt").all()).results]);
    for (const secret of [otp, code]) expect(stored).not.toContain(secret);
  });

  it("puts the code into the queue encrypted, and outside logs in production", async () => {
    const ctx = createExecutionContext();
    const request = new Request("https://api.example.com/api/auth/sign-up/email", { method: "POST", headers: from, body: JSON.stringify({ name: "Budi", email: "b2@example.com", password: "password-budi" }) });
    await app.fetch(request, { ...env, EMAIL_QUEUE: queue }, ctx);
    const { waitOnExecutionContext } = await import("cloudflare:test");
    await waitOnExecutionContext(ctx);
    expect(queued).toEqual([{ id: expect.any(String), code: expect.stringMatching(/^v1\./) }]);
    expect(logs.text()).not.toMatch(/b2@example\.com|\b\d{6}\b(?!-)/);
  });

  it("answers sign-up normally when the queue is down, and never mails the placeholder address", async () => {
    vi.spyOn(queue, "send").mockRejectedValue(new Error("down"));
    expect((await call("POST", "/api/auth/sign-up/email", { name: "B", email: "b3@example.com", password: "password-budi" }, from)).status).toBe(200);
    expect(logs.text()).toContain("email_not_queued");
    vi.restoreAllMocks();
    captureLogs();
    await call("POST", "/api/auth/email-otp/request-password-reset", { email: "admin@kctflare.invalid" }, from);
    expect(queued).toEqual([]);
  });

  it("sends a test through the chosen account only and shows why it failed", async () => {
    const [a] = [await add(resend), await add(smtp)];
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ name: "validation_error", message: "API key is invalid" }, { status: 401 }));
    const test = () => api("POST", `/email/providers/${a}/test`, { to: "saya@example.com" });
    expect(await test()).toMatchObject({ status: 422, body: { error: { code: "SEND_FAILED", message: "API key ditolak Resend." } } });
    expect((await providers())[0].health).toBe("needs_attention");
    fetch.mockImplementation(async () => Response.json({ id: "x" }));
    expect((await test()).status).toBe(204);
    // A successful test proves the account works again.
    expect((await providers())[0]).toMatchObject({ health: "healthy", sentToday: 1 });
    expect((await api("GET", "/email/messages")).body.items.map(({ kind, status }: any) => [kind, status])).toEqual([["test", "sent"], ["test", "failed"]]);
    expect(queued).toEqual([]);
  });

  it("shows unfinished emails past their time as failed, and pages the rest", async () => {
    await message(Date.now() - 1000);
    for (let i = 0; i < 20; i++) await message();
    const first = (await api("GET", "/email/messages")).body;
    expect([first.total, first.items.length, first.items.every(({ status }: any) => status === "queued" || status === "failed")]).toEqual([21, 20, true]);
    const second = (await api("GET", "/email/messages?page=2")).body;
    expect([...first.items, ...second.items].filter(({ status }: any) => status === "failed")).toHaveLength(1);
    expect((await api("GET", "/email/messages?page=0")).status).toBe(400);
  });
});

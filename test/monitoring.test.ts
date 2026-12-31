import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, captureLogs, metrics, migrate, points } from "./helpers";

const TOKEN = "cf-read-token_0123456789";
// 10:30 on 30 December in Jakarta, 03:30 UTC.
const NOW = Date.UTC(2026, 11, 30, 3, 30);
const HOUR = 3_600_000;
const JAKARTA = 7 * HOUR;

let logs: ReturnType<typeof captureLogs>;
let cookie: string;
let address = 0;
let accounts = 0;
let accountId: string;
let from: Record<string, string>;
let requests: { url: string; authorization: string | null; sql: string }[];
let answer: (sql: string) => Response | Promise<Response>;

const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();
const api = (method: string, path: string, body?: unknown) => call(method, `/api/admin${path}`, body, { ...from, origin: "http://localhost", cookie });
const rows = (data: object[]) => Response.json({ meta: [], data, rows: data.length });
const connect = (token = TOKEN) => api("PUT", "/settings/metrics", { accountId, token });
const stored = () => env.DB.prepare("SELECT value FROM setting WHERE key = 'metrics'").first<string>("value");

/** Cloudflare with data: `slots`, `p95` and `endpoints` are the rows of the three queries. */
const cloudflare = ({ slots = [] as object[], p95 = [] as object[], endpoints = [] as object[] } = {}) => (sql: string) =>
  rows(sql === "SHOW TABLES" ? [{ dataset: "kctflare_api" }] : sql.includes("AS slot") ? slots : sql.includes("AS p95") ? p95 : endpoints);

beforeAll(migrate);
beforeEach(async () => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `100.65.0.${++address}` };
  // A new account per test, so results cached by an earlier test are not used.
  accountId = (++accounts).toString(16).padStart(32, "a");
  for (const table of ["session", "audit_log", "rate_limit", "email_message", "email_provider", "setting"]) await run(`DELETE FROM ${table}`);
  await run("DELETE FROM user WHERE id <> 'installed-admin'");
  await run("UPDATE user SET must_change_password = 0");
  const reply = await call("POST", "/api/admin/session", { username: "admin", password: "admin123" }, { ...from, origin: "http://localhost" });
  cookie = reply.headers.get("set-cookie")!.split(";")[0]!;
  requests = [];
  answer = cloudflare();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init as RequestInit);
    const sql = await request.text();
    requests.push({ url: request.url, authorization: request.headers.get("authorization"), sql });
    return answer(sql);
  });
  points.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("recording requests", () => {
  it.each([
    ["GET", "/api/admin/users/secret-id-123?search=budi@example.com", "/api/admin/users/:id", 404],
    ["DELETE", "/api/admin/users/secret-id-123/sessions/secret-session", "/api/admin/users/:id/sessions/:sessionId", 404],
    // Declared before a later middleware, which must not hide the pattern.
    ["GET", "/api/admin/session", "/api/admin/session", 200],
    ["GET", "/api/v1/health", "/api/v1/health", 200],
    ["GET", "/api/v1/budi@example.com", "/api/v1/*", 404],
  ])("%s %s is stored as %s", async (method, path, route, status) => {
    expect((await call(method, path, undefined, { ...from, origin: "http://localhost", cookie })).status).toBe(status);
    expect(points).toEqual([{ indexes: [route], blobs: [method, route], doubles: [status, expect.any(Number)] }]);
    expect(logs.entries().findLast(({ event }) => event === "request")).toMatchObject({ route, status });
  });

  it("records rejected and failed requests as well", async () => {
    await call("GET", "/api/admin/overview", undefined, from);
    vi.spyOn(env.DB, "prepare").mockImplementation(() => {
      throw new Error("D1 is down");
    });
    await call("GET", "/api/v1/auth-methods", undefined, from);
    expect(points.map(({ blobs, doubles }) => [blobs![1], doubles![0]])).toEqual([["/api/admin/overview", 401], ["/api/v1/auth-methods", 500]]);
  });

  it("answers normally when recording fails", async () => {
    vi.spyOn(metrics, "writeDataPoint").mockImplementation(() => {
      throw new Error("dataset unavailable");
    });
    const reply = await call("GET", "/api/v1/health", undefined, from);
    expect(reply).toMatchObject({ status: 200, body: { status: "ok" } });
    expect(reply.headers.get("x-request-id")).toBeTruthy();
    expect(logs.text()).toContain("metric_not_recorded");
  });
});

describe("metrics access", () => {
  it("stores the token encrypted and never returns, logs or audits it", async () => {
    expect((await api("GET", "/settings/metrics")).body).toEqual({ accountId: "", hasToken: false });
    const reply = await connect();
    expect(reply).toMatchObject({ status: 200, body: { accountId, hasToken: true } });
    expect(requests).toEqual([
      { url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, authorization: `Bearer ${TOKEN}`, sql: "SHOW TABLES" },
    ]);
    expect((await api("GET", "/settings/metrics")).body).toEqual({ accountId, hasToken: true });
    const audit = JSON.stringify((await api("GET", "/audit-log")).body);
    expect(audit).toContain("metrics.update");
    for (const text of [JSON.stringify(reply.body), await stored(), audit, logs.text()]) expect(text).not.toContain(TOKEN);
  });

  it("keeps the stored token when the field is empty, and asks for one the first time", async () => {
    expect((await connect("")).body.error.code).toBe("TOKEN_REQUIRED");
    await connect();
    accountId = accountId.replace(/^a/, "b");
    expect((await connect("")).body).toEqual({ accountId, hasToken: true });
    expect(requests.at(-1)).toMatchObject({ url: expect.stringContaining(accountId), authorization: `Bearer ${TOKEN}` });
  });

  it.each([400, 401, 403, 404])("does not store credentials Cloudflare rejects with %i", async (status) => {
    answer = () => new Response("no", { status });
    expect((await connect()).body.error.code).toBe("METRICS_ACCESS_DENIED");
    expect(await stored()).toBeNull();
  });

  it.each([
    ["../../user", TOKEN],
    ["a".repeat(31), TOKEN],
    ["a".repeat(32), "token\r\nx-injected: 1"],
  ])("rejects malformed input %j", async (account, token) => {
    expect((await api("PUT", "/settings/metrics", { accountId: account, token })).status).toBe(400);
    expect(requests).toEqual([]);
  });

  it("asks for the token again when it can no longer be decrypted", async () => {
    await connect();
    await run("UPDATE setting SET value = json_set(value, '$.encryptedToken', 'v1.AAAA.AAAA') WHERE key = 'metrics'");
    expect((await api("GET", "/metrics?range=24h")).body.error).toMatchObject({ code: "METRICS_TOKEN_UNREADABLE", message: expect.stringContaining("Isi ulang") });
    expect((await connect()).status).toBe(200);
  });
});

describe("metrics", () => {
  const at = () => vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  // The session was created on the real clock, so it must not look expired or too old at NOW.
  const signInAtNow = async () => {
    at();
    await run("UPDATE session SET created_at = ?, updated_at = ?, expires_at = ?", NOW, NOW, NOW + 24 * HOUR);
    await connect();
    requests = [];
  };
  const slot = (time: number, step: number) => Math.floor((time + JAKARTA) / step);

  it("explains that access is not configured, without calling Cloudflare", async () => {
    expect(await api("GET", "/metrics?range=24h")).toMatchObject({ status: 409, body: { error: { code: "METRICS_NOT_CONFIGURED" } } });
    expect(requests).toEqual([]);
  });

  it("accepts only the listed ranges", async () => {
    await connect();
    for (const query of ["", "?range=90d", "?range=24h'%20OR%201=1"]) expect((await api("GET", `/metrics${query}`)).status).toBe(400);
    expect(requests).toHaveLength(1);
  });

  it("weighs sampled rows and fills quiet hours with zero", async () => {
    await signInAtNow();
    answer = cloudflare({
      // Counts as text too: ClickHouse does that for 64-bit numbers.
      slots: [{ slot: slot(NOW, HOUR), total: "1200", failed: "30" }, { slot: slot(NOW - 23 * HOUR, HOUR), total: 10, failed: 10 }],
      p95: [{ p95: 181.6 }],
      endpoints: [{ method: "POST", route: "/api/auth/sign-in/email", total: "50", failed: "40" }],
    });
    const { status, body } = await api("GET", "/metrics?range=24h");
    expect(status).toBe(200);
    expect(body.buckets).toHaveLength(24);
    expect(body.buckets[0]).toEqual({ label: "11.00", ok: 0, failed: 10 });
    expect(body.buckets[1]).toEqual({ label: "12.00", ok: 0, failed: 0 });
    expect(body.buckets[23]).toEqual({ label: "10.00", ok: 1170, failed: 30 });
    expect(body.p95LatencyMs).toBe(182);
    expect(body.failingEndpoints).toEqual([{ method: "POST", route: "/api/auth/sign-in/email", failed: 40, total: 50 }]);

    const sql = requests.map((request) => request.sql).join("\n");
    expect(sql).not.toContain("count(");
    expect(sql.match(/sum\(_sample_interval\) AS total, sumIf\(_sample_interval, double1 >= 400\) AS failed/g)).toHaveLength(2);
    expect(sql).toContain("quantileExactWeighted(0.95)(double2, _sample_interval)");
    expect(sql).toContain("ORDER BY failed DESC LIMIT 10");
  });

  it.each([
    ["24h", 24, Date.UTC(2026, 11, 29, 4), "11.00", "10.00"],
    ["7d", 7, Date.UTC(2026, 11, 23, 17), "24 Des", "30 Des"],
    ["30d", 30, Date.UTC(2026, 10, 30, 17), "1 Des", "30 Des"],
  ])("covers %s in Jakarta time", async (range, count, start, first, last) => {
    await signInAtNow();
    const { buckets } = (await api("GET", `/metrics?range=${range}`)).body;
    expect(buckets).toHaveLength(count);
    expect([buckets[0].label, buckets.at(-1).label]).toEqual([first, last]);
    expect(requests).toHaveLength(3);
    for (const { sql } of requests) expect(sql).toContain(`FROM kctflare_api WHERE timestamp >= toDateTime(${start / 1000})`);
  });

  it("asks Cloudflare at most once a minute per range", async () => {
    await signInAtNow();
    await api("GET", "/metrics?range=24h");
    await api("GET", "/metrics?range=24h");
    expect(requests).toHaveLength(3);
    await api("GET", "/metrics?range=7d");
    expect(requests).toHaveLength(6);
    vi.setSystemTime(NOW + 61_000);
    await api("GET", "/metrics?range=24h");
    expect(requests).toHaveLength(9);
  });

  it("is empty before the first request was recorded", async () => {
    await connect();
    answer = (sql) => (sql === "SHOW TABLES" ? rows([{ dataset: "another_app" }]) : new Response("unknown table", { status: 422 }));
    const { status, body } = await api("GET", "/metrics?range=7d");
    expect(status).toBe(200);
    expect(body).toMatchObject({ p95LatencyMs: 0, failingEndpoints: [] });
    expect(body.buckets.every(({ ok, failed }: { ok: number; failed: number }) => ok === 0 && failed === 0)).toBe(true);
  });

  it.each([
    ["a revoked token", () => new Response("no", { status: 403 }), "METRICS_ACCESS_DENIED"],
    ["an outage", () => new Response("no", { status: 500 }), "METRICS_UNAVAILABLE"],
    ["a rejected query", (sql: string) => (sql === "SHOW TABLES" ? cloudflare()(sql) : new Response("bad SQL", { status: 400 })), "METRICS_UNAVAILABLE"],
    ["a broken connection", () => Promise.reject(new TypeError("network")), "METRICS_UNAVAILABLE"],
    ["an unexpected answer", () => new Response("<html>"), "METRICS_UNAVAILABLE"],
  ])("reports %s, does not remember it, and keeps the overview working", async (_, failure, code) => {
    await connect();
    answer = failure;
    expect(await api("GET", "/metrics?range=24h")).toMatchObject({ status: 502, body: { error: { code } } });
    expect((await api("GET", "/overview")).status).toBe(200);
    expect(logs.text()).not.toContain(TOKEN);
    answer = cloudflare();
    expect((await api("GET", "/metrics?range=24h")).status).toBe(200);
  });
});

describe("overview", () => {
  const ago = (days: number) => Date.now() - days * 24 * HOUR;
  const addUser = (id: string, createdAt: number) => run("INSERT INTO user (id, name, email, created_at) VALUES (?1, ?1, ?1 || '@example.com', ?2)", id, createdAt);
  const addEmail = (id: string, status: string, createdAt: number) =>
    run("INSERT INTO email_message (id, recipient, kind, status, created_at) VALUES (?, 'a@example.com', 'test', ?, ?)", id, status, createdAt);

  it("counts users and failed emails without metrics access", async () => {
    await run("UPDATE user SET created_at = ?", ago(30));
    await addUser("old", ago(8));
    await addUser("new", ago(6));
    await addEmail("failed", "failed", ago(1));
    await addEmail("failed-long-ago", "failed", ago(8));
    await addEmail("sent", "sent", ago(1));
    expect(await api("GET", "/overview")).toMatchObject({
      status: 200,
      body: { userCount: 3, newUsersThisWeek: 1, failedEmails: 1, providers: [], googleEnabled: false, maintenanceEnabled: false, metricsConfigured: false },
    });
    expect(requests).toEqual([]);
    await connect();
    expect((await api("GET", "/overview")).body.metricsConfigured).toBe(true);
  });

  it("names a skipped provider and the reason, without its credential", async () => {
    await run(
      `INSERT INTO email_provider (id, type, name, position, from_name, from_address, encrypted_credential, health, health_detail)
       VALUES ('p1', 'resend', 'Resend utama', 1, 'KCT', 'a@example.com', 'v1.secret', 'needs_attention', 'API key ditolak Resend')`,
    );
    expect((await api("GET", "/overview")).body.providers).toEqual([
      { id: "p1", name: "Resend utama", enabled: true, health: "needs_attention", healthDetail: "API key ditolak Resend" },
    ]);
  });
});

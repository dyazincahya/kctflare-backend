import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import worker from "../src/index";
import { bearer, call, captureLogs, migrate, type Reply } from "./helpers";

const DEFAULT = { username: "admin", password: "admin123" };
const PASSWORD = "password-admin-baru";
const SAME_ORIGIN = { origin: "http://localhost" };
let logs: ReturnType<typeof captureLogs>;
let address = 0;
let from: Record<string, string>;

const api = (method: string, path: string, body?: unknown, cookie = "", headers: Record<string, string> = SAME_ORIGIN) =>
  call(method, `/api/admin${path}`, body, { ...from, ...headers, ...(cookie && { cookie }) });
const signIn = (credentials: object) => api("POST", "/session", credentials);
const cookieOf = (reply: Reply) => reply.headers.get("set-cookie")!.split(";")[0]!;
const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();

/** Back to a new installation, without repeating the migrations. */
async function reinstall() {
  await run("DELETE FROM session");
  await run("DELETE FROM audit_log");
  await run("DELETE FROM user WHERE id <> 'installed-admin'");
  await run("UPDATE user SET name = 'Admin', username = 'admin', email = 'admin@kctflare.invalid', role = 'admin', banned = 0, must_change_password = 1");
  await run("UPDATE account SET password = ?", installedHash);
}
let installedHash: string;

/** Signs in and replaces the installed password. */
async function ready() {
  const cookie = cookieOf(await signIn(DEFAULT));
  expect((await api("PUT", "/account/password", { currentPassword: DEFAULT.password, newPassword: PASSWORD }, cookie)).status).toBe(204);
  return cookie;
}

const routes = app.routes
  .filter(({ path, method }) => path.startsWith("/api/admin/") && method !== "ALL")
  .map(({ path, method }) => [method, path.replace("/api/admin", "").replace(/:\w+/g, "x")] as const);
const protectedRoutes = routes.filter(([method, path]) => path !== "/session" || method === "GET");

beforeAll(async () => {
  await migrate();
  installedHash = (await env.DB.prepare("SELECT password FROM account").first<string>("password"))!;
});
beforeEach(async () => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `203.0.113.${++address}` };
  await reinstall();
});
afterEach(() => vi.restoreAllMocks());

describe("installed admin", () => {
  it("signs in once installed and is asked for a new password", async () => {
    const reply = await signIn({ username: "Admin", password: "admin123" });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      id: "installed-admin", name: "Admin", username: "admin", email: "admin@kctflare.invalid", emailIsPlaceholder: true, mustChangePassword: true,
    });
    expect(reply.headers.get("set-cookie")).toMatch(/^__Host-kct_admin=[^;]+; Max-Age=604800; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    expect((await api("GET", "/session", undefined, cookieOf(reply))).body.mustChangePassword).toBe(true);
  });

  it("keeps the changed password, or the deletion, when migrations run again", async () => {
    await ready();
    await migrate();
    expect((await signIn(DEFAULT)).status).toBe(401);
    expect((await signIn({ ...DEFAULT, password: PASSWORD })).status).toBe(200);
  });
});

describe("access", () => {
  it("covers the known routes", () => {
    expect(protectedRoutes).toEqual(expect.arrayContaining([["GET", "/session"], ["PUT", "/account/password"], ["PUT", "/account"], ["GET", "/audit-log"], ["GET", "/users"], ["PUT", "/users/x/ban"], ["DELETE", "/users/x/sessions/x"]]));
  });

  it.each(protectedRoutes)("%s %s needs an admin session", async (method, path) => {
    const body = method === "GET" ? undefined : {};
    expect((await api(method, path, body)).body.error.code).toBe("UNAUTHORIZED");
    expect((await api(method, path, body, "__Host-kct_admin=abc.def")).status).toBe(401);

    const cookie = cookieOf(await signIn(DEFAULT));
    // The mobile credential is not accepted here, even when it belongs to an admin.
    const token = decodeURIComponent(cookie.split("=")[1]!);
    expect((await api(method, path, body, "", { ...SAME_ORIGIN, ...bearer(token) })).status).toBe(401);

    if (!["/session", "/account/password"].includes(path))
      expect(await api(method, path, body, cookie)).toMatchObject({ status: 403, body: { error: { code: "PASSWORD_CHANGE_REQUIRED" } } });

    await run("UPDATE user SET role = 'user'");
    expect(await api(method, path, body, cookie)).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
    await run("UPDATE user SET role = 'admin', banned = 1");
    expect((await api(method, path, body, cookie)).status).toBe(401);
  });

  it.each(routes.filter(([method]) => method !== "GET"))("%s %s rejects another site", async (method, path) => {
    const cookie = cookieOf(await signIn(DEFAULT));
    for (const headers of [{}, { origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }] as Record<string, string>[])
      expect((await api(method, path, DEFAULT, cookie, headers)).body.error.code).toBe("CROSS_SITE_REQUEST");
    expect((await api("GET", "/session", undefined, cookie)).status).toBe(200);
  });

  it("accepts a same-origin request through the development proxy", async () => {
    expect((await api("POST", "/session", DEFAULT, "", { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("ends the session on sign-out and after seven days", async () => {
    const cookie = cookieOf(await signIn(DEFAULT));
    const reply = await api("DELETE", "/session", undefined, cookie);
    expect(reply.status).toBe(204);
    expect(reply.headers.get("set-cookie")).toMatch(/^__Host-kct_admin=; Max-Age=0;.*Secure/);
    expect((await api("GET", "/session", undefined, cookie)).status).toBe(401);

    const old = cookieOf(await signIn(DEFAULT));
    await run("UPDATE session SET created_at = ?", Date.now() - 7 * 86_400_000 - 1000);
    expect((await api("GET", "/session", undefined, old)).status).toBe(401);
  });

  it("does not document the admin API publicly", async () => {
    expect(JSON.stringify((await call("GET", "/api/v1/openapi.json")).body)).not.toContain("admin");
  });
});

describe("username sign-in", () => {
  it("answers an ordinary user, an unknown name and a wrong password alike", async () => {
    await run("INSERT INTO user (id, name, email, email_verified, username, role) VALUES ('u2', 'Budi', 'budi@example.com', 1, 'budi', 'user')");
    await run("INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES ('a2', 'u2', 'credential', 'u2', ?)", installedHash);
    const replies = [await signIn({ username: "budi", password: "admin123" }), await signIn({ username: "tidak-ada", password: "admin123" }), await signIn({ username: "admin", password: "salah" })];
    for (const { status, body } of replies) {
      expect(status).toBe(401);
      expect({ ...body.error, requestId: "" }).toEqual({ code: "INVALID_CREDENTIALS", message: "Username, email, atau password salah.", requestId: "" });
    }
    expect(await env.DB.prepare("SELECT count(*) AS n FROM session").first("n")).toBe(0);
    expect(logs.text()).not.toContain("admin123");
  });

  it("limits one address without locking the owner out elsewhere", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await signIn({ ...DEFAULT, password: "salah" })).status);
    expect(statuses).toEqual([...Array(10).fill(401), 429]);
    from = { "cf-connecting-ip": "203.0.113.250" };
    expect((await signIn(DEFAULT)).status).toBe(200);
  });
});

describe("own account", () => {
  it("replaces the password, opens the panel and ends other sessions", async () => {
    const other = cookieOf(await signIn(DEFAULT));
    const cookie = cookieOf(await signIn(DEFAULT));
    const change = (currentPassword: string, newPassword: string) => api("PUT", "/account/password", { currentPassword, newPassword }, cookie);
    expect((await change("salah", PASSWORD)).body.error.code).toBe("INVALID_PASSWORD");
    expect(await change("admin123", "admin123")).toMatchObject({ status: 400, body: { error: { fields: [{ path: "newPassword" }] } } });
    expect((await change("admin123", "pendek")).status).toBe(400);
    expect((await api("GET", "/audit-log", undefined, cookie)).status).toBe(403);

    expect((await change("admin123", PASSWORD)).status).toBe(204);
    expect((await api("GET", "/session", undefined, other)).status).toBe(401);
    expect((await api("GET", "/audit-log", undefined, cookie)).status).toBe(200);
  });

  it("does not let a password reset restore the installed password", async () => {
    const reply = await call("POST", "/api/auth/email-otp/reset-password", { email: "admin@kctflare.invalid", otp: "000000", password: "admin123" }, from);
    expect(reply.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("changes the name and username, and refuses a taken one", async () => {
    const cookie = await ready();
    await run("INSERT INTO user (id, name, email, username, role) VALUES ('u2', 'Lain', 'lain@example.com', 'lain', 'user')");
    const input = { name: "Pemilik", username: "Pemilik.KCT" };
    expect((await api("PUT", "/account", input, cookie)).body).toMatchObject({
      name: "Pemilik", username: "pemilik.kct",
    });
    expect((await signIn({ username: "PEMILIK.kct", password: PASSWORD })).status).toBe(200);

    expect((await api("PUT", "/account", { ...input, username: "lain" }, cookie)).body.error.code).toBe("USERNAME_TAKEN");
    expect((await api("PUT", "/account", { ...input, username: "a b" }, cookie)).status).toBe(400);
    // Failed changes leave no trace: the audit entry belongs to the same batch.
    expect(await env.DB.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'account.update'").first("n")).toBe(1);
  });
});

describe("audit log", () => {
  it("records who, what, where and the request, without secrets", async () => {
    const cookie = cookieOf(await signIn(DEFAULT));
    const reply = await api("PUT", "/account/password", { currentPassword: "admin123", newPassword: PASSWORD }, cookie);
    const { items, total } = (await api("GET", "/audit-log", undefined, cookie)).body;
    expect(total).toBe(1);
    expect(items[0]).toEqual({
      id: expect.any(String), actor: "admin", action: "account.password.update", target: "admin",
      at: expect.any(String), ipAddress: from["cf-connecting-ip"], requestId: reply.headers.get("X-Request-Id"),
    });
    const stored = JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results);
    for (const secret of ["admin123", PASSWORD, cookie.split("=")[1]!.split(".")[0]!]) expect(stored).not.toContain(secret);
  });

  it("filters by actor, area and time, newest first, in pages", async () => {
    const cookie = await ready();
    await run("DELETE FROM audit_log");
    const add = (id: string, actor: string, action: string, at: number) =>
      run("INSERT INTO audit_log (id, actor_id, actor_name, action, target, outcome, request_id, created_at) VALUES (?, 'x', ?, ?, 't', 'success', 'r', ?)", id, actor, action, at);
    const start = Date.parse("2026-06-01T00:00:00Z");
    for (let i = 0; i < 25; i++) await add(`e${String(i).padStart(2, "0")}`, i % 2 ? "Siti" : "budi_a", i < 5 ? "user.ban" : "account.update", start + i * 3_600_000);

    const list = async (query: string) => (await api("GET", `/audit-log?${query}`, undefined, cookie)).body as { items: { id: string }[]; total: number };
    const first = await list("");
    expect([first.total, first.items.length, first.items[0]!.id]).toEqual([25, 20, "e24"]);
    expect((await list("page=2")).items.map(({ id }) => id)).toEqual(["e04", "e03", "e02", "e01", "e00"]);
    expect((await list("actor=SITI")).total).toBe(12);
    expect((await list("actor=%25")).total).toBe(0);
    expect((await list("action=user.")).total).toBe(5);
    expect((await list("from=2026-06-01T20:00:00.000Z")).total).toBe(5);
    expect((await list("actor=siti&action=user.")).total).toBe(2);
    for (const query of ["page=0", "page=x", "action='", "from=kemarin", "from="])
      expect((await api("GET", `/audit-log?${query}`, undefined, cookie)).status).toBe(400);
  });

  it("offers no way to change or delete entries", () => {
    expect(routes.filter(([, path]) => path.startsWith("/audit-log"))).toEqual([["GET", "/audit-log"]]);
  });

  it("drops entries older than 365 days and expired sign-in data every day", async () => {
    const day = 86_400_000;
    const now = Date.now();
    for (const [id, age] of [["old", 366], ["kept", 364]] as const)
      await run("INSERT INTO audit_log (id, actor_id, actor_name, action, target, outcome, request_id, created_at) VALUES (?, 'x', 'x', 'a', 't', 'success', 'r', ?)", id, now - age * day);
    for (const [id, expires] of [["old", now - 1000], ["kept", now + day]] as const) {
      await run("INSERT INTO session (id, token, user_id, expires_at) VALUES (?1, ?1, 'installed-admin', ?2)", id, expires);
      await run("INSERT INTO verification (id, identifier, value, expires_at) VALUES (?1, ?1, 'v', ?2)", id, expires);
      await run("INSERT OR REPLACE INTO rate_limit (key, count, expires_at) VALUES (?, 1, ?)", id, expires);
    }
    await worker.scheduled(createScheduledController(), env);
    for (const [table, column] of [["audit_log", "id"], ["session", "id"], ["verification", "id"], ["rate_limit", "key"]])
      expect((await env.DB.prepare(`SELECT ${column} AS id FROM ${table} WHERE ${column} IN ('old', 'kept')`).all()).results).toEqual([{ id: "kept" }]);
  });
});

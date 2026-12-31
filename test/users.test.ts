import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { describeClient } from "../src/modules/users/client";
import { bearer, call, captureLogs, migrate, type Reply } from "./helpers";

const PASSWORD = "admin123"; // Matches the seeded hash, which every test account shares.
const DAY = 86_400_000;
let logs: ReturnType<typeof captureLogs>;
let hash: string;
let address = 0;
let from: Record<string, string>;
let cookie: string;

const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();
const count = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).first<number>("n");
const api = (method: string, path: string, body?: unknown, as = cookie): Promise<Reply> =>
  call(method, `/api/admin${path}`, body, { ...from, origin: "http://localhost", cookie: as });
const audit = async () => (await env.DB.prepare("SELECT action, target FROM audit_log ORDER BY rowid").all()).results.map(({ action, target }) => [action, target]);

async function signIn(username: string, password = PASSWORD) {
  const reply = await api("POST", "/session", { username, password }, "");
  expect(reply.status).toBe(200);
  return reply.headers.get("set-cookie")!.split(";")[0]!;
}
const mobileSignIn = (email: string, password = PASSWORD) => call("POST", "/api/auth/sign-in/email", { email, password }, from);
const me = async (token: string) => (await call("GET", "/api/v1/me", undefined, { ...from, ...bearer(token) })).status;

/** Adds a verified account that signs in with PASSWORD. The id doubles as the email's local part. */
async function add(id: string, fields: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = { id, name: `Nama ${id}`, email: `${id}@example.com`, email_verified: 1, role: "user", ...fields };
  await run(`INSERT INTO user (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...Object.values(row));
  await run("INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES (?1, ?1, 'credential', ?1, ?2)", id, hash);
}

beforeAll(async () => {
  await migrate();
  hash = (await env.DB.prepare("SELECT password FROM account").first<string>("password"))!;
});
beforeEach(async () => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `198.51.100.${++address}` };
  for (const table of ["session", "audit_log", "rate_limit"]) await run(`DELETE FROM ${table}`);
  await run("DELETE FROM user WHERE id <> 'installed-admin'");
  await run("UPDATE user SET role = 'admin', banned = 0, ban_expires = NULL, must_change_password = 0");
  cookie = await signIn("admin");
});
afterEach(() => vi.restoreAllMocks());

describe("list", () => {
  const list = async (query = "") => (await api("GET", `/users?${query}`)).body as { items: any[]; total: number };

  it("pages from the newest and reports the total", async () => {
    for (let i = 0; i < 24; i++) await add(`u${String(i).padStart(2, "0")}`, { created_at: Date.now() + i * 1000 });
    const first = await list();
    expect([first.total, first.items.length, first.items[0].id]).toEqual([25, 20, "u23"]);
    const second = await list("page=2");
    expect([second.total, second.items.length]).toEqual([25, 5]);
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(25);
  });

  it("searches part of the name or email, literally", async () => {
    await add("budi", { name: "Budi Santoso" });
    await add("siti_a", { name: "Siti" });
    expect(await list("search=I@EXAMPLE")).toMatchObject({ total: 1, items: [{ id: "budi" }] });
    expect(await list("search=santo")).toMatchObject({ total: 1, items: [{ id: "budi" }] });
    expect(await list("search=_")).toMatchObject({ total: 1, items: [{ id: "siti_a" }] });
    expect((await list("search=%25")).total).toBe(0);
  });

  it("filters by role and status, with each account in exactly one status", async () => {
    await add("aktif");
    await add("baru", { email_verified: 0, role: null });
    await add("blokir", { banned: 1, ban_reason: "Spam" });
    await add("sementara", { banned: 1, ban_reason: "Spam", ban_expires: Date.now() + DAY, email_verified: 0 });
    await add("selesai", { banned: 1, ban_reason: "Spam", ban_expires: Date.now() - 1000 });
    const ids = async (query: string) => (await list(query)).items.map(({ id }) => id).sort();
    expect(await ids("status=active")).toEqual(["aktif", "installed-admin", "selesai"]);
    expect(await ids("status=unverified")).toEqual(["baru"]);
    expect(await ids("status=banned")).toEqual(["blokir", "sementara"]);
    expect(await ids("role=admin")).toEqual(["installed-admin"]);
    expect(await ids("role=user&status=active")).toEqual(["aktif", "selesai"]);
    for (const item of (await list()).items) expect(await ids(`status=${item.status}`)).toContain(item.id);
    expect((await api("GET", "/users/selesai")).body).not.toHaveProperty("banReason");
  });

  it("returns the sign-in methods and nothing sensitive", async () => {
    await add("budi");
    await run("INSERT INTO account (id, account_id, provider_id, user_id, id_token) VALUES ('g', 'g', 'google', 'budi', 'rahasia')");
    const { body } = await api("GET", "/users/budi");
    expect(body).toEqual({
      id: "budi", name: "Nama budi", email: "budi@example.com", role: "user", status: "active",
      loginMethods: expect.arrayContaining(["email", "google"]), createdAt: expect.any(String),
    });
    expect((await list("search=budi")).items).toEqual([body]);
    expect((await api("GET", "/users/tidak-ada")).status).toBe(404);
  });

  it("rejects invalid filters", async () => {
    for (const query of ["page=0", "role=root", "status=x", "search=" + "a".repeat(255)]) expect((await api("GET", `/users?${query}`)).status).toBe(400);
  });
});

describe("create and update", () => {
  const input = { name: " Dewi ", email: "Dewi@Example.com", role: "user", password: "password-dewi" };

  it("creates an account that can sign in, and records it without the password", async () => {
    const reply = await api("POST", "/users", input);
    expect(reply).toMatchObject({ status: 201, body: { name: "Dewi", email: "dewi@example.com", role: "user", status: "active", loginMethods: ["email"] } });
    expect((await mobileSignIn("dewi@example.com", input.password)).status).toBe(200);
    expect(await audit()).toEqual([["user.create", "dewi@example.com (user)"]]);
    expect(JSON.stringify(reply.body) + logs.text()).not.toContain(input.password);
  });

  it("refuses a taken email and invalid input without leaving anything behind", async () => {
    await api("POST", "/users", input);
    expect(await api("POST", "/users", input)).toMatchObject({ status: 409, body: { error: { code: "EMAIL_TAKEN" } } });
    for (const change of [{ role: "root" }, { password: "pendek" }, { password: "admin123" }, { email: "x" }, { name: " " }])
      expect((await api("POST", "/users", { ...input, email: "lain@example.com", ...change })).status).toBe(400);
    expect(await count("SELECT count(*) AS n FROM user")).toBe(2);
    expect(await count("SELECT count(*) AS n FROM account")).toBe(2);
    expect(await audit()).toHaveLength(1);
  });

  it("applies a new role on the next request, also for someone already signed in", async () => {
    await add("budi");
    await add("lain", { role: "admin" });
    const budi = await signIn("lain@example.com");
    expect((await api("PUT", "/users/lain", { name: "Nama lain", role: "user" })).body.role).toBe("user");
    expect((await api("GET", "/users", undefined, budi)).status).toBe(403);
    expect((await api("PUT", "/users/lain", { name: "Nama lain", role: "admin" })).body.role).toBe("admin");
    expect((await api("GET", "/users", undefined, budi)).status).toBe(200);
    expect(await audit()).toEqual([["user.role.update", "lain@example.com (user)"], ["user.role.update", "lain@example.com (admin)"]]);
  });

  it("lets a promoted user open the panel with their email", async () => {
    await add("budi");
    expect((await api("POST", "/session", { username: "budi@example.com", password: PASSWORD }, "")).status).toBe(401);
    await api("PUT", "/users/budi", { name: "Budi", role: "admin" });
    const budi = await signIn("Budi@Example.com");
    expect((await api("GET", "/users", undefined, budi)).status).toBe(200);
  });

  it("records a rename and a role change separately, and nothing when nothing changed", async () => {
    await add("budi");
    expect((await api("PUT", "/users/budi", { name: "Nama budi", role: "user" })).status).toBe(200);
    expect(await audit()).toEqual([]);
    await api("PUT", "/users/budi", { name: "Budi", role: "admin" });
    expect(await audit()).toEqual([["user.update", "budi@example.com"], ["user.role.update", "budi@example.com (admin)"]]);
    expect((await api("PUT", "/users/tidak-ada", { name: "X", role: "user" })).status).toBe(404);
  });
});

describe("ban", () => {
  it("ends every session, blocks sign-in and can be lifted", async () => {
    await add("budi");
    const tokens = [(await mobileSignIn("budi@example.com")).body.token, (await mobileSignIn("budi@example.com")).body.token];
    expect(await Promise.all(tokens.map(me))).toEqual([200, 200]);

    const expiresAt = new Date(Date.now() + DAY).toISOString();
    expect((await api("PUT", "/users/budi/ban", { reason: "Spam", expiresAt })).body).toMatchObject({ status: "banned", banReason: "Spam", banExpiresAt: expiresAt });
    expect(await Promise.all(tokens.map(me))).toEqual([401, 401]);
    expect(await count("SELECT count(*) AS n FROM session WHERE user_id = 'budi'")).toBe(0);
    expect((await mobileSignIn("budi@example.com")).body.error.code).toBe("ACCOUNT_BLOCKED");

    expect((await api("DELETE", "/users/budi/ban")).body.status).toBe("active");
    // Lifting the ban does not bring old sessions back.
    expect(await me(tokens[0])).toBe(401);
    expect((await mobileSignIn("budi@example.com")).status).toBe(200);
    await api("DELETE", "/users/budi/ban");
    expect(await audit()).toEqual([["user.ban", "budi@example.com"], ["user.unban", "budi@example.com"]]);
  });

  it("ends by itself at the chosen time", async () => {
    await add("budi");
    await api("PUT", "/users/budi/ban", { reason: "Spam", expiresAt: new Date(Date.now() + DAY).toISOString() });
    await run("UPDATE user SET ban_expires = ? WHERE id = 'budi'", Date.now() - 1000);
    expect((await mobileSignIn("budi@example.com")).status).toBe(200);
  });

  it("requires a reason and a future end", async () => {
    await add("budi");
    for (const body of [{ reason: " ", expiresAt: null }, { reason: "x", expiresAt: new Date(Date.now() - 1000).toISOString() }, { reason: "x", expiresAt: "besok" }])
      expect((await api("PUT", "/users/budi/ban", body)).status).toBe(400);
    expect((await api("PUT", "/users/tidak-ada/ban", { reason: "x", expiresAt: null })).status).toBe(404);
    expect(await audit()).toEqual([]);
  });
});

describe("sessions", () => {
  it("lists devices without tokens, then revokes one or all", async () => {
    await add("budi");
    from["user-agent"] = "okhttp/4.12.0";
    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) tokens.push((await mobileSignIn("budi@example.com")).body.token);
    const { body } = await api("GET", "/users/budi/sessions");
    expect(body).toHaveLength(3);
    expect(body[0]).toEqual({
      id: expect.any(String), client: "Aplikasi Android", ipAddress: from["cf-connecting-ip"],
      createdAt: expect.any(String), expiresAt: expect.any(String), current: false,
    });
    const stored = (await env.DB.prepare("SELECT id, token FROM session").all<{ id: string; token: string }>()).results;
    for (const { token } of stored) expect(JSON.stringify(body)).not.toContain(token);

    const target = stored.find(({ token }) => tokens[0]!.startsWith(token))!.id;
    expect((await api("DELETE", `/users/budi/sessions/${target}`)).status).toBe(204);
    expect(await Promise.all(tokens.map(me))).toEqual([401, 200, 200]);
    expect((await api("DELETE", `/users/budi/sessions/${target}`)).status).toBe(404);
    // A session is only reachable through its own user.
    expect((await api("DELETE", `/users/installed-admin/sessions/${body.find((item: { id: string }) => item.id !== target).id}`)).status).toBe(404);

    expect((await api("DELETE", "/users/budi/sessions")).status).toBe(204);
    expect(await Promise.all(tokens.map(me))).toEqual([401, 401, 401]);
    expect(await audit()).toEqual([["user.session.revoke", "budi@example.com"], ["user.sessions.revoke", "budi@example.com"]]);
    expect((await api("GET", "/users/tidak-ada/sessions")).status).toBe(404);
  });

  it("keeps the admin's own current session when revoking all of theirs", async () => {
    const other = await signIn("admin");
    expect((await api("DELETE", "/users/installed-admin/sessions")).status).toBe(204);
    expect((await api("GET", "/session", undefined, other)).status).toBe(401);
    expect((await api("GET", "/users/installed-admin/sessions")).body).toMatchObject([{ current: true }]);
  });

  it("names common clients", () => {
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    expect(describeClient(chrome)).toBe("Chrome di Windows");
    expect(describeClient(`${chrome} Edg/140.0.0.0`)).toBe("Edge di Windows");
    expect(describeClient("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1")).toBe("Safari di iOS");
    expect(describeClient("KCT/1 CFNetwork/1568 Darwin/24.0.0")).toBe("Aplikasi iOS");
    expect(describeClient("Dart/3.9 (dart:io)")).toBe("Dart/3.9 (dart:io)");
    expect(describeClient(null)).toBe("Perangkat tidak dikenal");
  });
});

describe("last active admin", () => {
  const demote = (id: string, as?: string) => api("PUT", `/users/${id}`, { name: "Baru", role: "user" }, as);
  const ban = (id: string, as?: string) => api("PUT", `/users/${id}/ban`, { reason: "x", expiresAt: null }, as);
  const activeAdmins = () => count("SELECT count(*) AS n FROM user WHERE role = 'admin' AND email_verified = 1 AND banned IS NOT 1");

  it("cannot be demoted or banned, and stays untouched", async () => {
    // None of these can sign in, so none of them counts.
    await add("diblokir", { role: "admin", banned: 1 });
    await add("belum", { role: "admin", email_verified: 0 });
    await add("biasa");
    const before = await env.DB.prepare("SELECT * FROM user WHERE id = 'installed-admin'").first();
    for (const reply of [await demote("installed-admin"), await ban("installed-admin")])
      expect(reply).toMatchObject({ status: 409, body: { error: { code: "LAST_ADMIN" } } });
    expect(await env.DB.prepare("SELECT * FROM user WHERE id = 'installed-admin'").first()).toEqual(before);
    expect((await api("GET", "/session")).status).toBe(200);
    expect(await audit()).toEqual([]);
    // Renaming the last admin is still fine.
    expect((await api("PUT", "/users/installed-admin", { name: "Pemilik", role: "admin" })).status).toBe(200);
  });

  it("can step down once someone else is an active admin", async () => {
    await add("budi", { role: "admin" });
    expect((await demote("installed-admin")).status).toBe(200);
    expect(await activeAdmins()).toBe(1);
  });

  const actions = {
    demotion: { act: demote, entries: 2 }, // The new name and the new role.
    ban: { act: ban, entries: 1 },
    "self-deletion": {
      act: async (id: string) => {
        const { body } = await mobileSignIn(`${id}@example.com`);
        return call("POST", "/api/v1/me/deletion", { password: PASSWORD }, { ...from, ...bearer(body.token) });
      },
      entries: 0,
    },
  };
  const names = Object.keys(actions) as (keyof typeof actions)[];
  it.each(names.flatMap((one) => names.map((two) => [one, two] as const)))("survives a simultaneous %s and %s", async (one, two) => {
    await add("a1", { role: "admin" });
    await add("a2", { role: "admin" });
    const [as1, as2] = [await signIn("a1@example.com"), await signIn("a2@example.com")];
    await run("UPDATE user SET banned = 1 WHERE id = 'installed-admin'");

    const replies = await Promise.all([actions[one].act("a1", as1), actions[two].act("a2", as2)]);
    expect(replies.map(({ status }) => (status < 300 ? "done" : status)).sort()).toEqual([409, "done"]);
    expect(await activeAdmins()).toBe(1);
    // Only the change that happened is recorded.
    expect(await audit()).toHaveLength(actions[replies[0]!.status < 300 ? one : two].entries);
  });
});

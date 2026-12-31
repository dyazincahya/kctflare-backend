import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { bearer, call, captureLogs, migrate, queue } from "./helpers";

const PASSWORD = "rahasia-pertama";
let logs: ReturnType<typeof captureLogs>;
let address = 0;
/** A new client address per test, so limits from one test do not reach another. */
let from: Record<string, string>;

const post = (path: string, body?: unknown, headers = {}) => call("POST", `/api/auth${path}`, body, { ...from, ...headers });
const signUp = (email: string, extra = {}) => post("/sign-up/email", { name: "Budi", email, password: PASSWORD, ...extra });
const signIn = (email: string, password = PASSWORD) => post("/sign-in/email", { email, password });
const verify = (email: string, otp = logs.otp(email)) => post("/email-otp/verify-email", { email, otp });
const me = (token: string) => call("GET", "/api/v1/me", undefined, { ...from, ...bearer(token) });
const wrong = (otp: string) => (otp === "000000" ? "111111" : "000000");

async function register(email: string) {
  await signUp(email);
  expect((await verify(email)).status).toBe(200);
  const { body } = await signIn(email);
  return body.token as string;
}

beforeAll(migrate);
beforeEach(() => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `192.0.2.${++address}` };
});
afterEach(() => vi.restoreAllMocks());

describe("sign-up and sign-in", () => {
  it("requires verification, then returns a working Bearer token", async () => {
    const email = "budi@example.com";
    expect(await signUp("Budi@Example.com")).toMatchObject({ status: 200, body: { success: true } });
    expect((await signIn(email)).body.error.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await verify(email)).status).toBe(200);

    const { status, body, headers } = await signIn(email);
    expect(status).toBe(200);
    expect(body.user).toEqual({ id: expect.any(String), name: "Budi", email });
    expect(headers.has("set-cookie")).toBe(false);
    expect((await me(body.token)).body).toMatchObject({ email, emailVerified: true, hasPassword: true });
  });

  it("ignores a role and other extra fields", async () => {
    const email = "role@example.com";
    await signUp(email, { role: "admin", emailVerified: true, username: "admin" });
    const row = await env.DB.prepare("SELECT role, email_verified, username FROM user WHERE email = ?").bind(email).first();
    expect(row).toEqual({ role: "user", email_verified: 0, username: null });
  });

  it.each([
    ["name", { name: " " }],
    ["email", { email: "bukan-email" }],
    ["password", { password: "1234567" }],
    ["password", { password: "x".repeat(129) }],
  ])("rejects an invalid %s", async (path, extra) => {
    const { status, body } = await signUp("invalid@example.com", extra);
    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: "VALIDATION_ERROR", fields: [{ in: "json", path }] });
  });

  it("answers the same for a registered address and leaves that account alone", async () => {
    const email = "terdaftar@example.com";
    await register(email);
    const again = await signUp(email, { password: "password-penyerang", name: "Penyerang" });
    const fresh = await signUp("baru@example.com");

    expect([again.status, again.body]).toEqual([fresh.status, fresh.body]);
    expect((await signIn(email, "password-penyerang")).status).toBe(401);
    expect((await signIn(email)).body.user.name).toBe("Budi");
  });

  it("drops the password of an earlier sign-up that never verified the address", async () => {
    const email = "korban@example.com";
    await signUp(email, { password: "password-penyerang", name: "Penyerang" });
    await signUp(email);
    await verify(email);
    expect((await signIn(email, "password-penyerang")).status).toBe(401);
    expect((await signIn(email)).body.user.name).toBe("Budi");
  });

  it("answers the same for an unknown address and a wrong password", async () => {
    await register("kredensial@example.com");
    const { error: unknown } = (await signIn("tidak-ada@example.com")).body;
    const { error: mismatch } = (await signIn("kredensial@example.com", "salah-sekali")).body;
    expect(unknown).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect({ ...mismatch, requestId: "" }).toEqual({ ...unknown, requestId: "" });
  });

  it("blocks a banned account", async () => {
    const email = "blokir@example.com";
    await register(email);
    await env.DB.prepare("UPDATE user SET banned = 1 WHERE email = ?").bind(email).run();
    expect(await signIn(email)).toMatchObject({ status: 403, body: { error: { code: "ACCOUNT_BLOCKED" } } });
  });
});

describe("exposed endpoints", () => {
  it.each(["/admin/list-users", "/admin/set-role", "/admin", "/list-sessions", "/get-session", "/sign-in/email-otp", "/update-user", "/delete-user", "/is-username-available", "/sign-in/username"])(
    "hides %s",
    async (path) => {
      for (const variant of [path, `${path}/`, `/${path}`, path.replace("/", "/%2e/")])
        for (const method of ["GET", "POST"])
          expect((await call(method, `/api/auth${variant}`, method === "POST" ? {} : undefined, from)).status).toBe(404);
    },
  );

  it("does not accept the unsigned token stored in the database, nor a session cookie", async () => {
    const token = await register("token@example.com");
    const raw = await env.DB.prepare("SELECT token FROM session ORDER BY created_at DESC").first<string>("token");
    expect(token.startsWith(raw!)).toBe(true);
    expect((await me(raw!)).status).toBe(401);
    expect((await call("GET", "/api/v1/me", undefined, { cookie: `better-auth.session_token=${token}` })).status).toBe(401);
  });

  it("keeps passwords, codes and addresses out of the log when the database fails", async () => {
    const broken = { ...env, DB: { prepare: (sql: string) => (/rate_limit/.test(sql) ? env.DB.prepare(sql) : env.DB.prepare(sql.replace(/"user"/g, '"missing"'))) } };
    const response = await app.fetch(
      new Request("http://localhost/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", ...from },
        body: JSON.stringify({ email: "privat@example.com", password: PASSWORD }),
      }),
      broken as unknown as typeof env,
    );
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("INTERNAL_ERROR");
    expect(logs.text()).toContain("unhandled_error");
    expect(logs.text()).not.toContain("privat@example.com");
    expect(logs.text()).not.toContain(PASSWORD);
  });
});

describe("one-time codes", () => {
  it("accepts a code once and stores it encrypted", async () => {
    const email = "sekali@example.com";
    await signUp(email);
    const otp = logs.otp(email)!;
    const { results } = await env.DB.prepare("SELECT value FROM verification").all<{ value: string }>();
    expect(results.some(({ value }) => value.includes(otp))).toBe(false);
    expect((await verify(email, otp)).status).toBe(200);
    expect((await verify(email, otp)).body.error.code).toBe("INVALID_OTP");
  });

  it("cancels a code after three wrong attempts, until a new one is requested", async () => {
    const email = "percobaan@example.com";
    await signUp(email);
    const otp = logs.otp(email)!;
    for (let i = 0; i < 3; i++) expect((await verify(email, wrong(otp))).status).toBe(400);
    expect((await verify(email, otp)).body.error.code).toBe("INVALID_OTP");

    await post("/email-otp/send-verification-otp", { email });
    expect((await verify(email)).status).toBe(200);
  });

  it("expires after ten minutes", async () => {
    const email = "kedaluwarsa@example.com";
    await signUp(email);
    const identifier = `email-verification-otp-${email}`;
    const expiresAt = await env.DB.prepare("SELECT expires_at FROM verification WHERE identifier = ?").bind(identifier).first<number>("expires_at");
    expect(Math.abs(expiresAt! - Date.now() - 600_000)).toBeLessThan(30_000);

    await env.DB.prepare("UPDATE verification SET expires_at = ? WHERE identifier = ?").bind(Date.now() - 1000, identifier).run();
    expect((await verify(email)).body.error.code).toBe("INVALID_OTP");
  });

  it("gives an unknown address the same answers as a registered one", async () => {
    const known = "dikenal@example.com";
    const unknown = "asing@example.com";
    await signUp(known);
    const strip = ({ status, body }: Awaited<ReturnType<typeof call>>) =>
      JSON.stringify([status, body.error ? { ...body.error, requestId: "" } : body]);
    for (const path of ["/email-otp/send-verification-otp", "/email-otp/request-password-reset"])
      expect(strip(await post(path, { email: known }))).toBe(strip(await post(path, { email: unknown })));
    // Four attempts, so the registered address also passes through its cancelled state.
    for (let i = 0; i < 4; i++) {
      expect(strip(await verify(known, wrong(logs.otp(known)!)))).toBe(strip(await verify(unknown, "000000")));
      const reset = (email: string) => post("/email-otp/reset-password", { email, otp: "000000", password: "password-baru" });
      expect(strip(await reset(known))).toBe(strip(await reset(unknown)));
    }
    expect(logs.otp(unknown)).toBeUndefined();
  });

  it("resets the password and revokes every session", async () => {
    const email = "lupa@example.com";
    const token = await register(email);
    await post("/email-otp/request-password-reset", { email });
    expect((await post("/email-otp/reset-password", { email, otp: logs.otp(email), password: "password-baru" })).status).toBe(200);

    expect((await me(token)).status).toBe(401);
    expect((await signIn(email)).status).toBe(401);
    expect((await signIn(email, "password-baru")).status).toBe(200);
  });

  it("prints codes only for local requests that opted in", async () => {
    const send = async (origin: string, bindings: object) => {
      const { createExecutionContext, waitOnExecutionContext } = await import("cloudflare:test");
      const ctx = createExecutionContext();
      const body = JSON.stringify({ name: "Budi", email: "produksi@example.com", password: PASSWORD });
      await app.fetch(new Request(`${origin}/api/auth/sign-up/email`, { method: "POST", headers: from, body }), { ...env, EMAIL_QUEUE: queue, ...bindings }, ctx);
      await waitOnExecutionContext(ctx);
    };
    await send("https://api.example.com", { LOCAL_OTP_LOG: "true" });
    await send("https://10.example.com", { LOCAL_OTP_LOG: "true" });
    await send("http://localhost", { LOCAL_OTP_LOG: undefined });
    expect(logs.text()).not.toContain("[local]");
    expect(logs.text()).not.toContain("produksi@example.com");
  });
});

describe("attempt limits", () => {
  it("limits one account across client addresses, and recovers after the window", async () => {
    const email = "bruteforce@example.com";
    const attempt = (i: number) => post("/sign-in/email", { email, password: "salah" }, { "cf-connecting-ip": `198.51.100.${i}` });
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt(i)).status);
    expect(statuses).toEqual([...Array(10).fill(401), 429]);

    const limited = await attempt(50);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await signIn("lain@example.com")).status).toBe(401);

    await env.DB.prepare("UPDATE rate_limit SET expires_at = ?").bind(Date.now() - 1).run();
    expect((await attempt(51)).status).toBe(401);
  });

  it.each([
    ["/sign-up/email", 30, { name: "x", password: PASSWORD }],
    ["/email-otp/send-verification-otp", 30, {}],
    ["/email-otp/request-password-reset", 30, {}],
    ["/email-otp/verify-email", 50, { otp: "000000" }],
    ["/email-otp/reset-password", 50, { otp: "000000", password: PASSWORD }],
  ])("limits one address on %s, also for concurrent requests", async (path, max, body) => {
    await env.DB.prepare("INSERT INTO rate_limit (key, count, expires_at) VALUES (?, ?, ?)")
      .bind(`${path}:ip:${from["cf-connecting-ip"]}`, max - 2, Date.now() + 60_000)
      .run();
    const replies = await Promise.all([1, 2, 3, 4, 5].map((i) => post(path, { email: `n${i}@example.com`, ...body })));
    expect(replies.filter(({ status }) => status === 429)).toHaveLength(3);
  });

  it("treats one IPv6 /64 as one client", async () => {
    const attempt = (ip: string) => post("/sign-out", {}, { "cf-connecting-ip": ip });
    expect((await attempt("2001:db8::1")).status).toBe(200);
    for (const ip of ["2001:db8::1", "2001:db8:0:0:9::1", "2001:DB8:0:0:1:2:3:4"])
      await post("/sign-in/email", { email: `${ip.length}@example.com`, password: "x" }, { "cf-connecting-ip": ip });
    expect(await env.DB.prepare("SELECT count FROM rate_limit WHERE key = '/sign-in/email:ip:2001:db8:0:0::/64'").first("count")).toBe(3);
  });

  it("does not store email addresses in limiter keys", async () => {
    await signIn("rahasia-kunci@example.com");
    const { results } = await env.DB.prepare("SELECT key FROM rate_limit").all<{ key: string }>();
    expect(JSON.stringify(results)).not.toContain("@");
  });
});

describe("account", () => {
  const api = (method: string, path: string, token: string, body?: unknown) => call(method, `/api/v1${path}`, body, { ...from, ...bearer(token) });

  it("requires a session on every /me route", async () => {
    for (const [method, path] of [["GET", "/me"], ["PATCH", "/me"], ["POST", "/me/deletion"], ["GET", "/me/sessions"], ["DELETE", "/me/sessions"], ["DELETE", "/me/sessions/x"]] as const) {
      expect((await call(method, `/api/v1${path}`, undefined, from)).body.error.code).toBe("UNAUTHORIZED");
      expect((await api(method, path, "abc.def")).status).toBe(401);
    }
  });

  it("changes only the name", async () => {
    const token = await register("nama@example.com");
    expect((await api("PATCH", "/me", token, { name: " Budi Baru ", role: "admin", emailVerified: false })).status).toBe(204);
    expect((await me(token)).body).toMatchObject({ name: "Budi Baru", emailVerified: true });
    expect(await env.DB.prepare("SELECT role FROM user WHERE email = 'nama@example.com'").first("role")).toBe("user");
    expect((await api("PATCH", "/me", token, { name: "" })).status).toBe(400);
  });

  it("lists sessions without tokens and revokes them immediately", async () => {
    const email = "sesi@example.com";
    const first = await register(email);
    const second = (await signIn(email)).body.token as string;
    const third = (await signIn(email)).body.token as string;
    const list = await api("GET", "/me/sessions", first);
    expect(list.body.sessions).toHaveLength(3);
    expect(list.body.sessions.filter((item: { current: boolean }) => item.current)).toHaveLength(1);
    expect(list.body.sessions[0].ipAddress).toBe(from["cf-connecting-ip"]);
    for (const token of [first, second, third]) expect(JSON.stringify(list.body)).not.toContain(token.split(".")[0]);

    const { id } = (await api("GET", "/me/sessions", second)).body.sessions.find((item: { current: boolean }) => item.current);
    const stranger = await register("orang-lain@example.com");
    expect((await api("DELETE", `/me/sessions/${id}`, stranger)).status).toBe(404);
    expect((await me(second)).status).toBe(200);
    expect((await api("DELETE", `/me/sessions/${id}`, first)).status).toBe(204);
    expect((await me(second)).status).toBe(401);

    expect((await api("DELETE", "/me/sessions", first)).status).toBe(204);
    expect((await me(third)).status).toBe(401);
    expect((await me(first)).status).toBe(200);
  });

  it("rejects the token after sign-out", async () => {
    const token = await register("keluar@example.com");
    expect((await post("/sign-out", undefined, bearer(token))).status).toBe(200);
    expect((await me(token)).status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const token = await register("lama@example.com");
    await env.DB.prepare("UPDATE session SET expires_at = ?").bind(Date.now() - 1000).run();
    expect((await me(token)).status).toBe(401);
  });

  it("deletes the account and its personal data after confirming the password", async () => {
    const email = "hapus@example.com";
    const token = await register(email);
    await post("/email-otp/request-password-reset", { email });
    await env.DB.prepare("INSERT INTO email_message (id, recipient, kind) VALUES ('m1', ?, 'verification')").bind(email).run();
    expect((await api("POST", "/me/deletion", token, {})).body.error.code).toBe("INVALID_PASSWORD");
    expect((await api("POST", "/me/deletion", token, { password: "salah" })).body.error.code).toBe("INVALID_PASSWORD");
    expect((await me(token)).status).toBe(200);

    const { id } = (await me(token)).body;
    expect((await api("POST", "/me/deletion", token, { password: PASSWORD })).status).toBe(204);
    expect((await me(token)).status).toBe(401);
    expect((await signIn(email)).status).toBe(401);
    for (const [table, column, value] of [["user", "id", id], ["session", "user_id", id], ["account", "user_id", id], ["email_message", "recipient", email]])
      expect(await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`).bind(value).first("n")).toBe(0);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM verification WHERE identifier LIKE ?").bind(`%${email}`).first("n")).toBe(0);
  });

  it("asks an account without a password to have signed in recently", async () => {
    const email = "tanpa-password@example.com";
    const token = await register(email);
    await env.DB.prepare("UPDATE account SET password = NULL, provider_id = 'google' WHERE user_id = (SELECT id FROM user WHERE email = ?)").bind(email).run();
    expect((await me(token)).body.hasPassword).toBe(false);
    await env.DB.prepare("UPDATE session SET created_at = ?").bind(Date.now() - 11 * 60_000).run();
    expect((await api("POST", "/me/deletion", token, {})).body.error.code).toBe("REAUTHENTICATION_REQUIRED");
    await env.DB.prepare("UPDATE session SET created_at = ?").bind(Date.now()).run();
    expect((await api("POST", "/me/deletion", token, {})).status).toBe(204);
  });

  it("keeps the last active admin, also when two delete themselves at once", async () => {
    const tokens = [await register("admin1@example.com"), await register("admin2@example.com"), await register("admin3@example.com")];
    await env.DB.prepare("UPDATE user SET role = 'admin' WHERE email LIKE 'admin_@example.com'").run();
    await env.DB.prepare("UPDATE user SET banned = 1 WHERE email IN ('admin3@example.com', 'admin@kctflare.invalid')").run();
    const replies = await Promise.all(tokens.slice(0, 2).map((token) => api("POST", "/me/deletion", token, { password: PASSWORD })));
    expect(replies.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(replies.find(({ status }) => status === 409)!.body.error.code).toBe("LAST_ADMIN");
  });
});

import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { bearer, call, captureLogs, migrate, queued } from "./helpers";

const WEB = "123-web.apps.googleusercontent.com";
const IOS = "123-ios.apps.googleusercontent.com";
const GOOGLE_ON = { enabled: true, webClientId: WEB, androidClientId: "", iosClientId: IOS };
const PLATFORM = { minimumVersion: "1.2.0", latestVersion: "1.10.0", storeUrl: "https://play.google.com/store/apps/details?id=x" };
const APP = { maintenance: { enabled: false, message: "" }, android: PLATFORM, ios: { ...PLATFORM, minimumVersion: "1.0.0", storeUrl: "" } };
let logs: ReturnType<typeof captureLogs>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let cookie: string;
let address = 0;
let from: Record<string, string>;

const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();
const api = (method: string, path: string, body?: unknown) => call(method, `/api/admin${path}`, body, { ...from, origin: "http://localhost", cookie });
const v1 = (path: string, token?: string) => call("GET", `/api/v1${path}`, undefined, { ...from, ...(token && bearer(token)) });
const post = (path: string, body: object) => call("POST", `/api/auth${path}`, body, from);
const audit = async () => (await env.DB.prepare("SELECT action, target FROM audit_log ORDER BY rowid").all()).results.map(({ action, target }) => [action, target]);

interface Claims {
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  nonce?: string;
  iss?: string;
  iat?: number;
}
const idToken = ({ aud = WEB, iss = "https://accounts.google.com", iat = Math.floor(Date.now() / 1000), sub = "g-1", ...claims }: Claims = {}, key = keys.privateKey) =>
  new SignJWT({ name: "Gita", email: "gita@example.com", email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuer(iss).setAudience(aud).setSubject(sub).setIssuedAt(iat).setExpirationTime(iat + 3600).sign(key);
const google = async (claims?: Claims, extra = {}) => post("/sign-in/google", { idToken: await idToken(claims), ...extra });

beforeAll(async () => {
  await migrate();
  keys = await generateKeyPair("RS256");
});
beforeEach(async () => {
  logs = captureLogs();
  from = { "cf-connecting-ip": `100.64.0.${++address}` };
  queued.length = 0;
  for (const table of ["session", "audit_log", "rate_limit", "verification", "email_message", "email_provider"]) await run(`DELETE FROM ${table}`);
  await run("DELETE FROM user WHERE id <> 'installed-admin'");
  await run("UPDATE user SET email = 'admin@kctflare.invalid', must_change_password = 0");
  const reply = await call("POST", "/api/admin/session", { username: "admin", password: "admin123" }, { ...from, origin: "http://localhost" });
  cookie = reply.headers.get("set-cookie")!.split(";")[0]!;
  // Through the API, so that values cached by an earlier test are dropped as well.
  await api("PUT", "/settings/google", { enabled: false, webClientId: "", androidClientId: "", iosClientId: "" });
  await api("PUT", "/settings/app", APP);
  await run("DELETE FROM audit_log");
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== "https://www.googleapis.com/oauth2/v3/certs") throw new Error(`Unexpected fetch: ${url}`);
    return Response.json({ keys: [jwk] });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("Google settings", () => {
  it("is off until client IDs are saved, and tells the app which ones to use", async () => {
    expect((await v1("/auth-methods")).body).toEqual({ email: { enabled: true }, google: { enabled: false, webClientId: null, androidClientId: null, iosClientId: null } });
    expect(await google()).toMatchObject({ status: 403, body: { error: { code: "GOOGLE_DISABLED" } } });

    expect((await api("PUT", "/settings/google", { ...GOOGLE_ON, webClientId: "", iosClientId: "" })).body.error).toMatchObject({ code: "GOOGLE_CLIENT_ID_REQUIRED", message: expect.stringContaining("client ID") });
    for (const webClientId of ["x", "https://a.apps.googleusercontent.com", "a.apps.googleusercontent.com.evil.example"])
      expect((await api("PUT", "/settings/google", { ...GOOGLE_ON, webClientId })).status).toBe(400);
    expect((await api("GET", "/settings/google")).body.enabled).toBe(false);

    expect((await api("PUT", "/settings/google", GOOGLE_ON)).body).toEqual(GOOGLE_ON);
    expect((await v1("/auth-methods")).body.google).toEqual({ enabled: true, webClientId: WEB, androidClientId: null, iosClientId: IOS });
    expect(await audit()).toEqual([["google.update", "aktif"]]);
  });

  it("follows a change made elsewhere within 60 seconds", async () => {
    await v1("/auth-methods");
    await run("UPDATE setting SET value = ? WHERE key = 'google'", JSON.stringify(GOOGLE_ON));
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 59_000);
    expect((await v1("/auth-methods")).body.google.enabled).toBe(true);
  });

  it("keeps existing sessions when turned off", async () => {
    await api("PUT", "/settings/google", GOOGLE_ON);
    const { token } = (await google()).body;
    await api("PUT", "/settings/google", { ...GOOGLE_ON, enabled: false });
    expect((await v1("/me", token)).status).toBe(200);
    expect((await google()).body.error.code).toBe("GOOGLE_DISABLED");
  });
});

describe("Google sign-in", () => {
  beforeEach(async () => void (await api("PUT", "/settings/google", GOOGLE_ON)));

  it("creates one account and signs into it again, also from another platform", async () => {
    const first = await google();
    expect(first).toMatchObject({ status: 200, body: { token: expect.any(String), user: { name: "Gita", email: "gita@example.com" } } });
    expect((await v1("/me", first.body.token)).body).toMatchObject({ emailVerified: true, hasPassword: false });
    expect((await google({ aud: IOS })).body.user.id).toBe(first.body.user.id);
    expect((await env.DB.prepare("SELECT role FROM user WHERE email = 'gita@example.com'").all()).results).toEqual([{ role: "user" }]);
    // The token itself is never stored.
    expect((await env.DB.prepare("SELECT provider_id, id_token, access_token FROM account WHERE user_id <> 'installed-admin'").all()).results).toEqual([{ provider_id: "google", id_token: null, access_token: null }]);
  });

  it("refuses tokens that are not for this app, not from Google, or not valid", async () => {
    const other = await generateKeyPair("RS256");
    const hour = 3600;
    const now = Math.floor(Date.now() / 1000);
    const replies = [
      await google({ aud: "lain.apps.googleusercontent.com" }),
      await google({ iss: "https://evil.example" }),
      await google({ iat: now - 2 * hour }),
      await google({ nonce: "a" }, { nonce: "b" }),
      await post("/sign-in/google", { idToken: await idToken({}, other.privateKey) }),
      await post("/sign-in/google", { idToken: "bukan-token" }),
    ];
    for (const reply of replies) expect(reply).toMatchObject({ status: 401, body: { error: { code: "INVALID_GOOGLE_TOKEN" } } });
    expect((await google({ nonce: "a" }, { nonce: "a" })).status).toBe(200);
    expect((await post("/sign-in/google", {})).status).toBe(400);
    expect((await post("/sign-in/social", { provider: "google", idToken: { token: await idToken() } })).status).toBe(404);
  });

  it("stores nothing for an address Google has not verified", async () => {
    for (const email_verified of [false, undefined])
      expect(await google({ email_verified })).toMatchObject({ status: 403, body: { error: { code: "GOOGLE_EMAIL_NOT_VERIFIED" } } });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM user").first("n")).toBe(1);
  });

  it("joins a verified local account, and both methods keep working", async () => {
    await post("/sign-up/email", { name: "Gita", email: "gita@example.com", password: "password-gita" });
    expect((await google()).body.error.code).toBe("ACCOUNT_NOT_LINKED");
    expect(await env.DB.prepare("SELECT count(*) AS n FROM account WHERE provider_id = 'google'").first("n")).toBe(0);

    await post("/email-otp/verify-email", { email: "gita@example.com", otp: logs.otp("gita@example.com")! });
    const linked = await google();
    const local = await post("/sign-in/email", { email: "gita@example.com", password: "password-gita" });
    expect([linked.status, local.status]).toEqual([200, 200]);
    expect(linked.body.user.id).toBe(local.body.user.id);
    expect((await v1("/me", linked.body.token)).body.hasPassword).toBe(true);
  });

  it("keeps a banned user out", async () => {
    await google();
    await run("UPDATE user SET banned = 1 WHERE email = 'gita@example.com'");
    expect((await google()).body.error.code).toBe("ACCOUNT_BLOCKED");
  });

  it("limits attempts per address", async () => {
    await run("INSERT INTO rate_limit (key, count, expires_at) VALUES (?, 50, ?)", `/sign-in/google:ip:${from["cf-connecting-ip"]}`, Date.now() + 60_000);
    expect((await google()).status).toBe(429);
  });
});

describe("app configuration", () => {
  it("gives each platform its own values without signing in", async () => {
    expect((await v1("/app-config?platform=android")).body).toEqual({ ...PLATFORM, maintenance: { enabled: false, message: null } });
    expect((await v1("/app-config?platform=ios")).body).toMatchObject({ minimumVersion: "1.0.0", storeUrl: null });
    expect((await v1("/app-config?platform=web")).status).toBe(400);
  });

  it("refuses inconsistent or unsafe values", async () => {
    const android = (change: object) => ({ ...APP, android: { ...PLATFORM, ...change } });
    expect((await api("PUT", "/settings/app", android({ minimumVersion: "1.10.1" }))).body.error.fields).toMatchObject([{ path: "android.minimumVersion" }]);
    // Compared as numbers: 1.9.0 is older than 1.10.0.
    expect((await api("PUT", "/settings/app", android({ minimumVersion: "1.9.0" }))).status).toBe(200);
    for (const input of [android({ latestVersion: "1.2" }), android({ latestVersion: "01.2.3" }), android({ storeUrl: "javascript:alert(1)" }), android({ storeUrl: "http://x.example" }), { ...APP, maintenance: { enabled: true, message: " " } }])
      expect((await api("PUT", "/settings/app", input)).status).toBe(400);
  });

  it("closes only the mobile API during maintenance", async () => {
    await run("INSERT INTO user (id, name, email, email_verified, role) VALUES ('b', 'Budi', 'budi@example.com', 1, 'user')");
    await run("INSERT INTO account (id, account_id, provider_id, user_id, password) SELECT 'b', 'b', 'credential', 'b', password FROM account WHERE user_id = 'installed-admin'");
    const { token } = (await post("/sign-in/email", { email: "budi@example.com", password: "admin123" })).body;
    const message = "Kembali pukul 10.00.";
    expect((await api("PUT", "/settings/app", { ...APP, maintenance: { enabled: true, message } })).status).toBe(200);

    for (const path of ["/me", "/me/sessions", "/auth-methods", "/tidak-ada"])
      expect(await v1(path, token)).toMatchObject({ status: 503, body: { error: { code: "MAINTENANCE", message } } });
    expect((await v1("/health")).status).toBe(200);
    expect((await v1("/app-config?platform=android")).body.maintenance).toEqual({ enabled: true, message });

    const reply = await call("POST", "/api/admin/session", { username: "admin", password: "admin123" }, { ...from, origin: "http://localhost" });
    expect(reply.status).toBe(200);
    expect((await api("PUT", "/settings/app", APP)).status).toBe(200);
    expect((await v1("/me", token)).status).toBe(200);
    expect(await audit()).toEqual([["app_config.update", "maintenance aktif"], ["app_config.update", "maintenance nonaktif"]]);
  });
});

describe("admin email change", () => {
  const NEW = "pemilik@example.com";
  const ask = (email = NEW) => api("POST", "/account/email", { email });
  const confirm = (code: string) => api("PUT", "/account/email", { code });
  const current = () => env.DB.prepare("SELECT email FROM user WHERE id = 'installed-admin'").first("email");
  const wrong = () => (logs.otp(NEW) === "000000" ? "111111" : "000000");
  beforeEach(async () => {
    const provider = { type: "resend", name: "R", fromName: "", fromAddress: "a@example.com", enabled: true, dailyLimit: null, monthlyLimit: null, credential: "re_x" };
    expect((await api("POST", "/email/providers", provider)).status).toBe(201);
    await run("DELETE FROM audit_log");
  });

  it("changes only after the code sent to the new address", async () => {
    expect((await ask("Pemilik@Example.com")).status).toBe(204);
    expect(queued).toHaveLength(1);
    expect(await env.DB.prepare("SELECT recipient, kind FROM email_message").first()).toEqual({ recipient: NEW, kind: "email_change" });
    expect(await current()).toBe("admin@kctflare.invalid");
    const code = logs.otp(NEW)!;
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM verification").all()).results)).not.toMatch(new RegExp(`${code}|pemilik`));

    expect((await confirm(wrong())).body.error.code).toBe("INVALID_OTP");
    expect((await confirm(code)).body).toMatchObject({ email: NEW, emailIsPlaceholder: false });
    expect((await confirm(code)).body.error.code).toBe("INVALID_OTP");
    expect(await audit()).toEqual([["account.email.update", NEW]]);
  });

  it("stops guessing, and a new code replaces the old one", async () => {
    await ask();
    const old = logs.otp(NEW)!;
    for (let i = 0; i < 5; i++) expect((await confirm(wrong())).status).toBe(400);
    expect((await confirm(old)).status).toBe(429);
    await ask();
    const next = logs.otp(NEW)!;
    if (next !== old) expect((await confirm(old)).status).toBe(400);
    expect((await confirm(next)).status).toBe(200);
  });

  it("rejects an expired code and an address that was taken meanwhile", async () => {
    await ask();
    await run("INSERT INTO user (id, name, email) VALUES ('x', 'X', ?)", NEW);
    expect((await confirm(logs.otp(NEW)!)).body.error.code).toBe("EMAIL_TAKEN");
    await run("UPDATE verification SET expires_at = 1");
    expect((await confirm(logs.otp(NEW)!)).body.error.code).toBe("INVALID_OTP");
    expect(await current()).toBe("admin@kctflare.invalid");
  });

  it("explains why a code cannot be sent", async () => {
    await run("INSERT INTO user (id, name, email) VALUES ('x', 'X', 'lain@example.com')");
    expect((await ask("lain@example.com")).body.error.code).toBe("EMAIL_TAKEN");
    expect((await ask("x@y.invalid")).status).toBe(400);
    await run("UPDATE user SET email = ? WHERE id = 'installed-admin'", NEW);
    expect((await ask()).body.error.code).toBe("EMAIL_UNCHANGED");
    await run("UPDATE email_provider SET enabled = 0");
    expect((await ask("baru@example.com")).body.error.code).toBe("EMAIL_NOT_READY");
    expect(queued).toEqual([]);
  });

  it("does not change the email through the ordinary account form", async () => {
    expect((await api("PUT", "/account", { name: "Pemilik", username: "admin", email: NEW })).status).toBe(200);
    expect(await current()).toBe("admin@kctflare.invalid");
  });
});

it("drops email history after 90 days", async () => {
  for (const [id, days] of [["old", 91], ["kept", 89]] as const) {
    await run("INSERT INTO email_message (id, recipient, kind, status, created_at) VALUES (?, 'a@example.com', 'test', 'sent', ?)", id, Date.now() - days * 86_400_000);
    await run("INSERT INTO email_attempt (id, message_id, provider_name, outcome) VALUES (?1, ?1, 'x', 'sent')", id);
  }
  await worker.scheduled(createScheduledController(), env);
  for (const table of ["email_message", "email_attempt"]) expect((await env.DB.prepare(`SELECT id FROM ${table}`).all()).results).toEqual([{ id: "kept" }]);
});

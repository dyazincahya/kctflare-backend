import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createAuth } from "./auth";

const WEB = "web.apps.googleusercontent.com";
const ANDROID = "android.apps.googleusercontent.com";
let keys: Awaited<ReturnType<typeof generateKeyPair>>;

beforeAll(async () => {
  await applyD1Migrations(env.DB, (env as unknown as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS);
  keys = await generateKeyPair("RS256");
});

beforeEach(async () => {
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "spike", alg: "RS256", use: "sig" };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== "https://www.googleapis.com/oauth2/v3/certs") throw new Error(`Unexpected fetch: ${url}`);
    return Response.json({ keys: [jwk] });
  });
});
afterEach(() => vi.restoreAllMocks());

function googleToken(audience: string, email = "g@example.com") {
  return new SignJWT({ email, email_verified: true, name: "Google User" })
    .setProtectedHeader({ alg: "RS256", kid: "spike" })
    .setIssuer("https://accounts.google.com")
    .setSubject(`sub-${email}`)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(keys.privateKey);
}

function call(auth: ReturnType<typeof createAuth>, path: string, body?: unknown, token?: string) {
  return auth.handler(
    new Request(`https://example.com/api/auth${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
}

async function hasSession(auth: ReturnType<typeof createAuth>, token: string) {
  return (await (await call(auth, "/get-session", undefined, token)).json()) !== null;
}

it("creates and immediately revokes a bearer session on D1", async () => {
  const auth = createAuth(env.DB, []);
  const signUp = await call(auth, "/sign-up/email", {
    name: "Admin",
    email: "admin@example.com",
    password: "rahasia123",
    username: "admin",
  });
  expect(signUp.status).toBe(200);

  const signIn = await call(auth, "/sign-in/username", { username: "admin", password: "rahasia123" });
  const token = signIn.headers.get("set-auth-token")!;
  expect(await hasSession(auth, token)).toBe(true);

  expect((await call(auth, "/sign-out", {}, token)).status).toBe(200);
  expect(await hasSession(auth, token)).toBe(false);
});

it.each([WEB, ANDROID])("accepts a Google ID token for %s without a client secret", async (audience) => {
  const auth = createAuth(env.DB, [WEB, ANDROID]);
  const response = await call(auth, "/sign-in/social", {
    provider: "google",
    idToken: { token: await googleToken(audience, `${audience.split(".")[0]}@example.com`) },
  });
  expect(response.status).toBe(200);
  expect(await hasSession(auth, response.headers.get("set-auth-token")!)).toBe(true);
});

it("rejects a Google ID token for an unknown audience", async () => {
  const response = await call(createAuth(env.DB, [WEB]), "/sign-in/social", {
    provider: "google",
    idToken: { token: await googleToken("other.apps.googleusercontent.com") },
  });
  expect(response.status).toBe(401);
});

it("rejects Google sign-in when the provider is disabled", async () => {
  const response = await call(createAuth(env.DB, []), "/sign-in/social", {
    provider: "google",
    idToken: { token: await googleToken(WEB) },
  });
  expect(response.ok).toBe(false);
});

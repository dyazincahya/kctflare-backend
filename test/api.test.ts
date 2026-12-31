import { createRoute, z } from "@hono/zod-openapi";
import { env, exports } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/app";
import { user } from "../src/db/schema";
import { createPlatformApp, createRouter, rateLimit } from "../src/platform/app";
import { EXAMPLE_APP_SECRET, type AppEnv } from "../src/platform/env";
import { log } from "../src/platform/log";
import { captureLogs, migrate } from "./helpers";

interface ErrorBody {
  error: { code: string; message: string; requestId: string; fields?: { in: string; path: string; message: string }[] };
}
const errorOf = async (response: Response) => ((await response.json()) as ErrorBody).error;

beforeAll(migrate);
afterEach(() => vi.restoreAllMocks());

describe("errors and request ID", () => {
  it("returns a JSON 404 with a request ID that is also in the log", async () => {
    const logs = captureLogs();
    const response = await exports.default.fetch("https://example.com/api/unknown?email=a@example.com", {
      headers: { "X-Request-Id": "chosen-by-client" },
    });
    const error = await errorOf(response);

    expect(response.status).toBe(404);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get("X-Request-Id")).toBe(error.requestId);
    expect(logs.entries()).toContainEqual(expect.objectContaining({ event: "request", requestId: error.requestId, status: 404 }));
    expect(logs.text()).not.toContain("a@example.com");
  });

  it("hides internal details from the response and bound values from the log", async () => {
    const logs = captureLogs();
    const failing = createPlatformApp();
    failing.get("/api/fail", async (c) => {
      await drizzle(c.env.DB).insert(user).values({ id: "1", name: "n", email: "private@example.com" });
      await drizzle(c.env.DB).insert(user).values({ id: "1", name: "n", email: "private@example.com\n    at private.line" });
      return c.body(null);
    });
    const response = await failing.request("/api/fail", {}, env);
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(body).error.code).toBe("INTERNAL_ERROR");
    expect(body).not.toMatch(/stack|insert into|UNIQUE|private/i);
    expect(body).not.toContain(env.APP_SECRET);
    expect(logs.text()).toContain("UNIQUE constraint failed");
    expect(logs.text()).not.toContain("private@example.com");
    expect(logs.text()).not.toContain("private.line");
    expect(logs.entries()).toContainEqual(
      expect.objectContaining({ event: "unhandled_error", requestId: response.headers.get("X-Request-Id") }),
    );
  });

  it("redacts sensitive fields at any depth", () => {
    const logs = captureLogs();
    log("info", "test", { newPassword: "s1", nested: [{ apiKey: "s2", headers: { Authorization: "s3" } }], otp: "s4", status: 200 });

    expect(logs.text()).not.toMatch(/"s\d"/);
    expect(logs.entries()[0]).toMatchObject({ status: 200, newPassword: "[redacted]" });
  });
});

describe("validation and OpenAPI", () => {
  const handled = vi.fn();
  const validated = createPlatformApp();
  validated.route(
    "/api/v1",
    createRouter().openapi(
      createRoute({
        method: "post",
        path: "/items/{id}",
        request: {
          params: z.object({ id: z.uuid() }),
          body: { required: true, content: { "application/json": { schema: z.object({ profile: z.object({ age: z.number() }) }) } } },
        },
        responses: { 204: { description: "OK" } },
      }),
      (c) => {
        handled();
        return c.body(null, 204);
      },
    ),
  );
  const post = (id: string, body: string) =>
    validated.request(`/api/v1/items/${id}`, { method: "POST", body, headers: { "Content-Type": "application/json" } }, env);
  const id = crypto.randomUUID();

  it("names the invalid field and does not run the handler", async () => {
    captureLogs();
    const badBody = await post(id, JSON.stringify({ profile: { age: "x" } }));
    expect(badBody.status).toBe(400);
    expect(await errorOf(badBody)).toMatchObject({ code: "VALIDATION_ERROR", fields: [{ in: "json", path: "profile.age" }] });

    const badParam = await post("not-a-uuid", JSON.stringify({ profile: { age: 1 } }));
    expect(await errorOf(badParam)).toMatchObject({ code: "VALIDATION_ERROR", fields: [{ in: "param", path: "id" }] });

    const malformed = await post(id, "{");
    expect(malformed.status).toBe(400);
    expect((await errorOf(malformed)).code).toBe("BAD_REQUEST");

    expect(handled).not.toHaveBeenCalled();
    expect((await post(id, JSON.stringify({ profile: { age: 1 } }))).status).toBe(204);
  });

  it("documents every /api/v1 route", async () => {
    captureLogs();
    const path = "/api/v1/openapi.json";
    const response = await app.request(path, {}, env);
    const document = (await response.json()) as { paths: Record<string, Record<string, unknown>> };
    const documented = Object.entries(document.paths).flatMap(([route, methods]) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${route}`),
    );
    const registered = app.routes
      .filter((route) => route.path.startsWith("/api/v1/") && route.path !== path && route.method !== "ALL")
      .map((route) => `${route.method} ${route.path.replace(/:(\w+)/g, "{$1}")}`);

    expect(registered).toContain("GET /api/v1/health");
    expect(documented.sort()).toEqual([...new Set(registered)].sort());
  });
});

describe("rate limit", () => {
  it("returns 429 per client address", { timeout: 30_000 }, async () => {
    captureLogs();
    const call = (ip: string) => app.request("/api/v1/health", { headers: { "cf-connecting-ip": ip } }, env);
    let limited: Response | undefined;
    for (let i = 0; i < 700 && !limited; i++) {
      const response = await call("192.0.2.1");
      if (response.status === 429) limited = response;
    }

    expect(limited?.headers.get("Retry-After")).toBe("60");
    expect((await errorOf(limited!)).code).toBe("RATE_LIMITED");
    expect((await call("192.0.2.2")).status).toBe(200);
  });

  it("counts a signed-in user by ID, and lets requests through when the limiter fails", async () => {
    const logs = captureLogs();
    const limit = vi.fn().mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error("down"));
    const signedIn = createRouter();
    signedIn.use((c, next) => {
      c.set("auth", { user: { id: "u1" } } as AppEnv["Variables"]["auth"]);
      return next();
    }, rateLimit);
    signedIn.get("/", (c) => c.text("ok"));
    const bindings = { ...env, API_RATE_LIMITER: { limit } } as unknown as AppEnv["Bindings"];

    expect((await signedIn.request("/", {}, bindings)).status).toBe(200);
    expect(limit).toHaveBeenCalledWith({ key: "user:u1" });
    expect((await signedIn.request("/", {}, bindings)).status).toBe(200);
    expect(logs.text()).toContain("rate_limiter_failed");
  });
});

describe("health and configuration", () => {
  it("returns 200 when ready", async () => {
    captureLogs();
    const response = await app.request("/api/v1/health", {}, env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("returns 503 everywhere while APP_SECRET is invalid, without its value", async () => {
    const logs = captureLogs();
    const bindings = { ...env, APP_SECRET: EXAMPLE_APP_SECRET };
    for (const path of ["/api/v1/health", "/api/v1/openapi.json", "/api/unknown"]) {
      const response = await app.request(path, {}, bindings);
      const body = await response.text();
      expect(response.status).toBe(503);
      expect(JSON.parse(body).error.code).toBe("SERVICE_UNAVAILABLE");
      expect(body).not.toMatch(/APP_SECRET|ganti-dengan/);
    }
    expect(logs.text()).toContain("APP_SECRET still has the example value");
    expect(logs.text()).not.toContain(EXAMPLE_APP_SECRET);
  });

  it("returns 503 without details when the database is unavailable", async () => {
    captureLogs();
    const DB = { prepare: () => ({ run: () => Promise.reject(new Error("D1_ERROR: no such table: user")) }) };
    const response = await app.request("/api/v1/health", {}, { ...env, DB: DB as unknown as D1Database });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/D1|table/);
  });
});

import { OpenAPIHono, z } from "@hono/zod-openapi";
import { createMiddleware } from "hono/factory";
import type { Context, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { id } from "zod/locales";
import { appSecretProblem, type AppEnv } from "./env";
import { AppError, handleError, handleNotFound, validationError } from "./errors";
import { log } from "./log";
import { recordRequest } from "./metrics";
import { clientKey, tooManyRequests } from "./strict-rate-limit";

z.config(id());

/** Router whose validation failures use the standard error format. Every module must build on this. */
export const createRouter = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) throw validationError(result.target, result.error);
    },
  });

/** The pattern of the endpoint, or of the closest middleware when no endpoint matched. */
function routePattern(c: Context<AppEnv>) {
  const routes = matchedRoutes(c);
  return (routes.findLast(({ method }) => method !== "ALL") ?? routes.at(-1))?.path ?? "";
}

const requestContext = createMiddleware<AppEnv>(async (c, next) => {
  // Always generated here. A client-supplied ID could collide with or impersonate another request in the logs.
  const requestId = crypto.randomUUID();
  const start = Date.now();
  c.set("requestId", requestId);
  await next();
  c.header("X-Request-Id", requestId);
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  // The route pattern, not the URL, so IDs and query values stay out of the logs and metrics.
  const route = routePattern(c);
  const durationMs = Date.now() - start;
  log("info", "request", { requestId, method: c.req.method, route, status: c.res.status, durationMs });
  recordRequest(c, route, durationMs);
});

const requireConfiguration = createMiddleware<AppEnv>(async (c, next) => {
  const problem = appSecretProblem(c.env.APP_SECRET);
  if (problem) {
    log("error", "invalid_configuration", { requestId: c.get("requestId"), problem });
    throw new AppError(503, "SERVICE_UNAVAILABLE", "Layanan belum siap digunakan.");
  }
  await next();
});

/** Approximate, per Cloudflare location. Sign-in and other sensitive endpoints need their own strict limit. */
export const rateLimit = createMiddleware<AppEnv>(async (c, next) => {
  const userId = c.get("auth")?.user.id;
  const key = userId ? `user:${userId}` : `ip:${clientKey(c)}`;
  // Fails open: a limiter outage must not take the whole API down.
  const { success } = await c.env.API_RATE_LIMITER.limit({ key }).catch((error: unknown) => {
    log("error", "rate_limiter_failed", { requestId: c.get("requestId"), error });
    return { success: true };
  });
  if (!success) throw tooManyRequests(c, 60);
  await next();
});

export const HEALTH_PATH = "/api/v1/health";

/** `identify` resolves the session. It runs before the general limit so that limit can apply per user. */
export function createPlatformApp(identify?: MiddlewareHandler<AppEnv>) {
  const app = createRouter();
  app.onError(handleError);
  app.notFound(handleNotFound);
  app.use("/api/*", requestContext);
  app.use("/api/*", (c, next) => (c.req.path === HEALTH_PATH ? next() : requireConfiguration(c, next)));
  if (identify) app.use("/api/*", (c, next) => (c.req.path === HEALTH_PATH ? next() : identify(c, next)));
  app.use("/api/*", rateLimit);
  return app;
}

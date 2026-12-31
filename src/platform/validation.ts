import type { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "./env";
import { AppError, validationError } from "./errors";

function parse<T extends z.ZodType>(source: string, schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(source, result.error);
  return result.data;
}

/** For routes outside the public OpenAPI document. Documented routes validate through createRoute. */
export async function readJson<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.output<T>> {
  const json: unknown = await c.req.json().catch(() => {
    throw new AppError(400, "BAD_REQUEST", "Request tidak dapat diproses.");
  });
  return parse("json", schema, json);
}

export const readQuery = <T extends z.ZodType>(c: Context<AppEnv>, schema: T): z.output<T> => parse("query", schema, c.req.query());

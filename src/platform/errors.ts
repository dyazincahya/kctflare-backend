import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./env";
import { log } from "./log";

/** An expected failure. `code` is part of the API contract, `message` is shown to people. */
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly fields?: { in: string; path: string; message: string }[],
  ) {
    super(message);
  }
}

export const validationError = (source: string, { issues }: Pick<z.ZodError, "issues">) =>
  new AppError(
    400,
    "VALIDATION_ERROR",
    "Data yang dikirim tidak valid.",
    issues.map((issue) => ({ in: source, path: issue.path.join("."), message: issue.message })),
  );

export const errorSchema = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: "VALIDATION_ERROR" }),
      message: z.string(),
      requestId: z.string(),
      fields: z.array(z.object({ in: z.string(), path: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi("Error");

export const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: errorSchema } },
});

function toAppError(error: Error): AppError | null {
  if (error instanceof AppError) return error;
  // Raised by Hono for malformed bodies and similar. Its own text is not part of our contract.
  if (error instanceof HTTPException && error.status < 500)
    return new AppError(error.status as ContentfulStatusCode, "BAD_REQUEST", "Request tidak dapat diproses.");
  return null;
}

export function handleError(error: Error, c: Context<AppEnv>) {
  const requestId = c.get("requestId");
  let known = toAppError(error);
  if (!known) {
    log("error", "unhandled_error", { requestId, error });
    known = new AppError(500, "INTERNAL_ERROR", "Terjadi kesalahan di server. Coba lagi nanti.");
  }
  const { status, code, message, fields } = known;
  return c.json({ error: { code, message, requestId, ...(fields && { fields }) } }, status);
}

export const handleNotFound = (c: Context<AppEnv>) =>
  handleError(new AppError(404, "NOT_FOUND", "Endpoint tidak ditemukan."), c);

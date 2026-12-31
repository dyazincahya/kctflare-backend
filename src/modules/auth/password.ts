import { z } from "@hono/zod-openapi";

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
/** Password of the installed admin account. It is public, so nobody may choose it. */
const DEFAULT_PASSWORD = "admin123";

export const currentPassword = z.string().min(1).max(PASSWORD_MAX);
export const newPassword = z
  .string()
  .min(PASSWORD_MIN)
  .max(PASSWORD_MAX)
  .refine((value) => value !== DEFAULT_PASSWORD, "Password baru tidak boleh sama dengan password bawaan.");

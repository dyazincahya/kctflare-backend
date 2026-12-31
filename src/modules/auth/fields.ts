import { z } from "@hono/zod-openapi";

export const email = z.email().max(254).toLowerCase();
export const displayName = z.string().trim().min(1).max(100);

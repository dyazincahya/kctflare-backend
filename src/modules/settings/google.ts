import { z } from "@hono/zod-openapi";
import { AppError } from "../../platform/errors";
import { readSetting } from "./store";

const clientId = z
  .string()
  .trim()
  .max(200)
  .regex(/^([\w-]+\.apps\.googleusercontent\.com)?$/, "Client ID harus berakhiran .apps.googleusercontent.com.");

export const googleSettings = z.object({ enabled: z.boolean(), webClientId: clientId, androidClientId: clientId, iosClientId: clientId });
export type GoogleSettings = z.infer<typeof googleSettings>;

export const GOOGLE_KEY = "google";
export const readGoogle = (d1: D1Database) =>
  readSetting<GoogleSettings>(d1, GOOGLE_KEY, { enabled: false, webClientId: "", androidClientId: "", iosClientId: "" });

/** The audiences an ID token may have. Empty while Google sign-in is off. */
export const acceptedClientIds = ({ enabled, webClientId, androidClientId, iosClientId }: GoogleSettings) =>
  enabled ? [webClientId, androidClientId, iosClientId].filter(Boolean) : [];

export function assertUsable(settings: GoogleSettings) {
  if (settings.enabled && !acceptedClientIds(settings).length)
    throw new AppError(400, "GOOGLE_CLIENT_ID_REQUIRED", "Isi client ID Web, Android, atau iOS sebelum mengaktifkan login Google.");
}

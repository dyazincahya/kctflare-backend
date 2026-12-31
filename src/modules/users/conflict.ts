import { AppError } from "../../platform/errors";

/** Translates a violated unique column of the user table. Returns other errors unchanged. */
export function uniqueConflict(error: unknown): unknown {
  const reason = String(error instanceof Error && error.cause ? error.cause : error);
  if (reason.includes("UNIQUE constraint failed: user.username"))
    return new AppError(409, "USERNAME_TAKEN", "Username sudah dipakai akun lain.");
  if (reason.includes("UNIQUE constraint failed: user.email")) return new AppError(409, "EMAIL_TAKEN", "Email sudah dipakai akun lain.");
  return error;
}

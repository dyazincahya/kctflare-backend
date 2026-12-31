import { createRoute, z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { AppError, errorResponse } from "../../platform/errors";
import { enforceLimit } from "../../platform/strict-rate-limit";
import { createAuth } from "../auth/auth";
import { displayName } from "../auth/fields";
import { currentPassword } from "../auth/password";
import { requireUser } from "../auth/session";
import { deleteAccount, findPasswordHash, listSessions, rename, revokeOtherSessions, revokeSession } from "./service";

/** How recent a sign-in must be to confirm a deletion when the account has no password. */
const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

const profileSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    image: z.string().nullable(),
    hasPassword: z.boolean().openapi({ description: "false jika akun hanya memakai login Google" }),
    createdAt: z.iso.datetime(),
  })
  .openapi("Profile");

const sessionSchema = z
  .object({
    id: z.string(),
    current: z.boolean(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  })
  .openapi("Session");

const json = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ required: true, content: { "application/json": { schema } } });
const shared = { tags: ["Account"], security: [{ bearer: [] }] };
const unauthorized = { 401: errorResponse("Belum login"), 429: errorResponse("Terlalu banyak request") };

export const accountRoutes = createRouter();
accountRoutes.openAPIRegistry.registerComponent("securitySchemes", "bearer", { type: "http", scheme: "bearer" });
accountRoutes.use("/me/*", requireUser);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "get",
    path: "/me",
    summary: "Lihat profil sendiri",
    responses: { 200: json("Profil", profileSchema), ...unauthorized },
  }),
  async (c) => {
    const { id, name, email, emailVerified, image, createdAt } = c.get("auth")!.user;
    const hasPassword = (await findPasswordHash(c.env.DB, id)) !== null;
    return c.json({ id, name, email, emailVerified, image: image ?? null, hasPassword, createdAt: createdAt.toISOString() }, 200);
  },
);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "patch",
    path: "/me",
    summary: "Ubah nama tampilan",
    request: { body: body(z.object({ name: displayName })) },
    responses: { 204: { description: "Tersimpan" }, 400: errorResponse("Data tidak valid"), ...unauthorized },
  }),
  async (c) => {
    await rename(c.env.DB, c.get("auth")!.user.id, c.req.valid("json").name);
    return c.body(null, 204);
  },
);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "post",
    path: "/me/deletion",
    summary: "Hapus akun secara permanen",
    description: "Akun dengan password wajib mengirim password. Akun tanpa password harus baru login dalam 10 menit terakhir.",
    request: { body: body(z.object({ password: currentPassword.optional() })) },
    responses: {
      204: { description: "Akun dihapus" },
      400: errorResponse("Data tidak valid"),
      403: errorResponse("Konfirmasi identitas gagal"),
      409: errorResponse("Admin aktif terakhir"),
      ...unauthorized,
    },
  }),
  async (c) => {
    const { user, session } = c.get("auth")!;
    await enforceLimit(c, `/me/deletion:user:${user.id}`, { max: 5, windowSeconds: 600 });
    const hash = await findPasswordHash(c.env.DB, user.id);
    if (hash) {
      const { password } = c.req.valid("json");
      const context = await (await createAuth(c)).$context;
      if (!password || !(await context.password.verify({ hash, password })))
        throw new AppError(403, "INVALID_PASSWORD", "Password salah.");
    } else if (Date.now() - session.createdAt.getTime() > RECENT_SIGN_IN_MS) {
      throw new AppError(403, "REAUTHENTICATION_REQUIRED", "Login ulang sebelum menghapus akun.");
    }
    if (!(await deleteAccount(c.env.DB, user))) throw new AppError(409, "LAST_ADMIN", "Admin aktif terakhir tidak dapat dihapus.");
    return c.body(null, 204);
  },
);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "get",
    path: "/me/sessions",
    summary: "Lihat sesi aktif",
    responses: { 200: json("Sesi aktif, terbaru lebih dulu", z.object({ sessions: z.array(sessionSchema) })), ...unauthorized },
  }),
  async (c) => {
    const { user, session } = c.get("auth")!;
    const sessions = (await listSessions(c.env.DB, user.id)).map((item) => ({
      ...item,
      current: item.id === session.id,
      createdAt: item.createdAt.toISOString(),
      expiresAt: item.expiresAt.toISOString(),
    }));
    return c.json({ sessions }, 200);
  },
);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "delete",
    path: "/me/sessions",
    summary: "Cabut semua sesi lain",
    responses: { 204: { description: "Sesi lain dicabut" }, ...unauthorized },
  }),
  async (c) => {
    const { user, session } = c.get("auth")!;
    await revokeOtherSessions(c.env.DB, user.id, session.id);
    return c.body(null, 204);
  },
);

accountRoutes.openapi(
  createRoute({
    ...shared,
    method: "delete",
    path: "/me/sessions/{id}",
    summary: "Cabut satu sesi",
    request: { params: z.object({ id: z.string().min(1).max(64) }) },
    responses: { 204: { description: "Sesi dicabut" }, 404: errorResponse("Sesi tidak ditemukan"), ...unauthorized },
  }),
  async (c) => {
    if (!(await revokeSession(c.env.DB, c.get("auth")!.user.id, c.req.valid("param").id)).length)
      throw new AppError(404, "NOT_FOUND", "Sesi tidak ditemukan.");
    return c.body(null, 204);
  },
);

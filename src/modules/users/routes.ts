import { z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { readJson, readQuery } from "../../platform/validation";
import { displayName, email } from "../auth/fields";
import { newPassword } from "../auth/password";
import { banUser, createUser, getUser, listUsers, listUserSessions, revokeUserSession, revokeUserSessions, unbanUser, updateUser } from "./service";

const role = z.enum(["admin", "user"]);

/** Mounted inside the admin router, which already checked the session, role and password. */
export const userRoutes = createRouter();

userRoutes.get("/", async (c) => {
  const query = readQuery(
    c,
    z.object({
      search: z.string().trim().max(254).default(""),
      role: role.optional(),
      status: z.enum(["active", "unverified", "banned"]).optional(),
      page: z.coerce.number().int().min(1).max(100_000).default(1),
    }),
  );
  return c.json(await listUsers(c.env.DB, query));
});
userRoutes.post("/", async (c) => {
  const input = await readJson(c, z.object({ name: displayName, email, role, password: newPassword }));
  return c.json(await createUser(c, input), 201);
});

userRoutes.get("/:id", async (c) => c.json(await getUser(c.env.DB, c.req.param("id"))));
userRoutes.put("/:id", async (c) => c.json(await updateUser(c, c.req.param("id"), await readJson(c, z.object({ name: displayName, role })))));

userRoutes.put("/:id/ban", async (c) => {
  const input = await readJson(
    c,
    z.object({
      reason: z.string().trim().min(1).max(500),
      expiresAt: z.iso
        .datetime()
        .transform((value) => new Date(value))
        .refine((value) => value.getTime() > Date.now(), "Waktu berakhir harus di masa depan.")
        .nullable(),
    }),
  );
  return c.json(await banUser(c, c.req.param("id"), input));
});
userRoutes.delete("/:id/ban", async (c) => c.json(await unbanUser(c, c.req.param("id"))));

userRoutes.get("/:id/sessions", async (c) => c.json(await listUserSessions(c, c.req.param("id"))));
userRoutes.delete("/:id/sessions", async (c) => {
  await revokeUserSessions(c, c.req.param("id"));
  return c.body(null, 204);
});
userRoutes.delete("/:id/sessions/:sessionId", async (c) => {
  await revokeUserSession(c, c.req.param("id"), c.req.param("sessionId"));
  return c.body(null, 204);
});

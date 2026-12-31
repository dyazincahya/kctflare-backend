import { z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { readJson, readQuery } from "../../platform/validation";
import { displayName, email } from "../auth/fields";
import { currentPassword, newPassword } from "../auth/password";
import { listAudit } from "../audit/service";
import { emailRoutes } from "../email/routes";
import { monitoringRoutes } from "../monitoring/routes";
import { settingsRoutes } from "../settings/routes";
import { userRoutes } from "../users/routes";
import { PLACEHOLDER_DOMAIN } from "../email/queue";
import { changePassword, updateAccount } from "./account";
import { confirmEmailChange, requestEmailChange } from "./email-change";
import { findAdmin, requireAdmin, requireOwnPassword, sameOrigin, signIn, signOut } from "./session";

const username = z
  .string()
  .regex(/^[a-z0-9_.]{3,30}$/i, "Username 3 sampai 30 karakter: huruf, angka, titik, atau garis bawah.")
  .toLowerCase();

/** The panel's API. Plain routes on purpose: it stays out of the public OpenAPI document. */
export const adminRoutes = createRouter();

adminRoutes.use("*", sameOrigin);

adminRoutes.post("/session", async (c) => {
  const body = await readJson(c, z.object({ username: z.string().min(1).max(254).toLowerCase(), password: currentPassword }));
  return c.json(await signIn(c, body.username, body.password));
});
adminRoutes.delete("/session", async (c) => {
  await signOut(c);
  return c.body(null, 204);
});

adminRoutes.use("*", requireAdmin);

adminRoutes.get("/session", async (c) => c.json(await findAdmin(c.env.DB, { id: c.get("auth")!.user.id })));
adminRoutes.put("/account/password", async (c) => {
  const body = await readJson(c, z.object({ currentPassword, newPassword }));
  await changePassword(c, body.currentPassword, body.newPassword);
  return c.body(null, 204);
});

// Everything below stays closed until the installed password has been replaced.
adminRoutes.use("*", requireOwnPassword);

adminRoutes.put("/account", async (c) => {
  await updateAccount(c, await readJson(c, z.object({ name: displayName, username })));
  return c.json(await findAdmin(c.env.DB, { id: c.get("auth")!.user.id }));
});

// The address receives password resets, so it only changes after its owner confirmed a code.
adminRoutes.post("/account/email", async (c) => {
  const address = email.refine((value) => !value.endsWith(PLACEHOLDER_DOMAIN), "Alamat ini tidak bisa menerima email.");
  await requestEmailChange(c, (await readJson(c, z.object({ email: address }))).email);
  return c.body(null, 204);
});
adminRoutes.put("/account/email", async (c) => {
  await confirmEmailChange(c, (await readJson(c, z.object({ code: z.string().regex(/^\d{6}$/) }))).code);
  return c.json(await findAdmin(c.env.DB, { id: c.get("auth")!.user.id }));
});

adminRoutes.route("/users", userRoutes);
adminRoutes.route("/email", emailRoutes);
adminRoutes.route("/settings", settingsRoutes);
adminRoutes.route("/", monitoringRoutes);

adminRoutes.get("/audit-log", async (c) => {
  const query = readQuery(
    c,
    z.object({
      actor: z.string().max(100).default(""),
      action: z.string().regex(/^[a-z_.]*$/).max(50).default(""),
      from: z.iso.datetime().transform((value) => new Date(value)).optional(),
      page: z.coerce.number().int().min(1).max(100_000).default(1),
    }),
  );
  return c.json(await listAudit(c.env.DB, query));
});

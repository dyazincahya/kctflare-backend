import { z } from "@hono/zod-openapi";
import { createRouter } from "../../platform/app";
import { readJson, readQuery } from "../../platform/validation";
import { email } from "../auth/fields";
import { createProvider, deleteProvider, listMessages, listProviders, reorderProviders, sendTest, updateProvider } from "./service";

const singleLine = (max: number) => z.string().trim().max(max).regex(/^\P{Cc}*$/u);
const limit = z.number().int().min(1).max(100_000_000).nullable();
const shared = {
  name: singleLine(100).min(1),
  // These four would end or split the name inside "Name <address>".
  fromName: singleLine(100).regex(/^[^<>"\\]*$/, "Nama pengirim tidak boleh memuat < > \" atau \\."),
  fromAddress: email,
  enabled: z.boolean(),
  dailyLimit: limit,
  monthlyLimit: limit,
  credential: z.string().max(1000).regex(/^\P{Cc}*$/u),
};
const provider = z.discriminatedUnion("type", [
  // The panel sends its unused server fields along. They are ignored.
  z.object({ ...shared, type: z.literal("resend") }).transform((input) => ({ ...input, host: "", port: 0, username: "" })),
  z.object({
    ...shared,
    type: z.literal("smtp"),
    host: z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, "Masukkan nama host tanpa http:// atau spasi."),
    port: z.union([z.literal(465), z.literal(587)], "Gunakan port 465 atau 587. Port lain, termasuk 25, tidak didukung."),
    username: singleLine(254).min(1),
  }),
]);

/** Mounted inside the admin router, which already checked the session, role and password. */
export const emailRoutes = createRouter();

emailRoutes.get("/providers", async (c) => c.json(await listProviders(c.env.DB)));
emailRoutes.post("/providers", async (c) => c.json(await createProvider(c, await readJson(c, provider)), 201));
emailRoutes.put("/providers/order", async (c) => {
  await reorderProviders(c, (await readJson(c, z.object({ ids: z.array(z.string()).max(100) }))).ids);
  return c.body(null, 204);
});
emailRoutes.put("/providers/:id", async (c) => c.json(await updateProvider(c, c.req.param("id"), await readJson(c, provider))));
emailRoutes.delete("/providers/:id", async (c) => {
  await deleteProvider(c, c.req.param("id"));
  return c.body(null, 204);
});
emailRoutes.post("/providers/:id/test", async (c) => {
  await sendTest(c, c.req.param("id"), (await readJson(c, z.object({ to: email }))).to);
  return c.body(null, 204);
});

emailRoutes.get("/messages", async (c) => {
  const { page } = readQuery(c, z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) }));
  return c.json(await listMessages(c.env.DB, page));
});

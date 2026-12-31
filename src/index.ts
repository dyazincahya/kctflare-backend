import { app } from "./app";
import { consumeEmails, type EmailTask } from "./modules/email/queue";
import { cleanUp } from "./modules/maintenance/cleanup";

export default {
  fetch: app.fetch,
  queue: (batch, env) => consumeEmails(batch, env),
  scheduled: (_controller, env) => cleanUp(env.DB),
} satisfies ExportedHandler<Env, EmailTask>;

import { encrypt, decrypt } from "../../platform/crypto";
import { log } from "../../platform/log";
import { deliver, fail, type Send } from "./delivery";
import type { EmailKind } from "./templates";

/** Reserved so that it never receives mail (RFC 2606). The installed admin starts with it. */
export const PLACEHOLDER_DOMAIN = ".invalid";

/** The one-time code travels encrypted and is not stored anywhere in the email history. */
export interface EmailTask {
  id: string;
  code: string;
}
const codeContext = (id: string) => `email_message:${id}:code`;

/** Records the email and hands it to the queue. It is never sent after `expiresAt`. */
export async function queueEmail(env: Env, { to, kind, code, expiresAt }: { to: string; kind: EmailKind; code: string; expiresAt: Date }) {
  if (to.endsWith(PLACEHOLDER_DOMAIN)) return;
  const id = crypto.randomUUID();
  const task: EmailTask = { id, code: await encrypt(env.APP_SECRET, code, codeContext(id)) };
  await env.DB.prepare("INSERT INTO email_message (id, recipient, kind, expires_at) VALUES (?, ?, ?, ?)").bind(id, to, kind, expiresAt.getTime()).run();
  try {
    await env.EMAIL_QUEUE.send(task);
  } catch (error) {
    await fail(env.DB, id);
    throw error;
  }
}

/** Handles both queues. Tasks reach the dead-letter queue after the last retry. */
export async function consumeEmails(batch: MessageBatch<EmailTask>, env: Env, send?: Send) {
  const dead = batch.queue.endsWith("-dlq");
  await Promise.all(
    batch.messages.map(async (message) => {
      const { id, code } = message.body;
      try {
        const wait = dead ? await fail(env.DB, id) : await deliver(env, id, await decrypt(env.APP_SECRET, code, codeContext(id)), message.attempts, send);
        if (wait === null) message.ack();
        else message.retry({ delaySeconds: wait });
      } catch (error) {
        log("error", "email_task_failed", { messageId: id, error });
        message.retry({ delaySeconds: 30 });
      }
    }),
  );
}

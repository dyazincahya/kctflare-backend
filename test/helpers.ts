import { applyD1Migrations, createExecutionContext, waitOnExecutionContext, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { app } from "../src/app";
import type { EmailTask } from "../src/modules/email/queue";

export const migrations = (env as unknown as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS;

export const migrate = () => applyD1Migrations(env.DB, migrations);

/** Collects everything the Worker logs, as text. */
export function captureLogs() {
  const lines: string[] = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((line: string) => void lines.push(line));
  return {
    text: () => lines.join("\n"),
    entries: () => lines.filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>),
    /** Newest code "sent" to an address, from the local stand-in for email. */
    otp: (email: string) => lines.findLast((line) => line.startsWith("[local]") && line.includes(` ${email}: `))?.slice(-6),
  };
}

const LOCAL = "http://localhost";

/** Tasks the app queued. Tests hand them to the consumer themselves, so nothing runs in between. */
export const queued: EmailTask[] = [];
export const queue = { send: async (task: EmailTask) => void queued.push(task) } as unknown as Queue;

/** Data points the app recorded. */
export const points: AnalyticsEngineDataPoint[] = [];
export const metrics: AnalyticsEngineDataset = { writeDataPoint: (point) => void points.push(point!) };

export interface Reply {
  status: number;
  headers: Headers;
  body: any;
}

/** Calls the whole app and waits for its background work, such as sending a code. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const ctx = createExecutionContext();
  const request = new Request(LOCAL + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await app.fetch(request, { ...env, EMAIL_QUEUE: queue, METRICS: metrics, LOCAL_OTP_LOG: "true" }, ctx);
  const text = await response.text();
  await waitOnExecutionContext(ctx);
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { build, preview } from "vite";
import { unstable_startWorker } from "wrangler";
import { BACKEND_URL, METRICS_TOKEN, OUTBOX, WORK_DIR } from "./backend";

// In-process servers: Playwright's webServer needs taskkill on Windows and hangs when it is not on PATH.
export default async function setup() {
  const [stopSample, stopBackend] = await Promise.all([startSample(), startBackend()]);
  return async () => void (await Promise.all([stopSample(), stopBackend()]));
}

async function startSample() {
  const outDir = "node_modules/.cache/sample-dist";
  await build({ mode: "sample", logLevel: "error", build: { outDir, emptyOutDir: true } });
  const server = await preview({ logLevel: "error", build: { outDir }, preview: { host: "127.0.0.1", port: 5199, strictPort: true } });
  return () => server.close();
}

/** The production build on the real Worker with an empty database, as right after installation. */
async function startBackend() {
  rmSync(WORK_DIR, { recursive: true, force: true });
  mkdirSync(WORK_DIR, { recursive: true });
  const outDir = `${WORK_DIR}/dist`;
  const persist = `${WORK_DIR}/state`;
  await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "DB", "--local", "--persist-to", persist], { stdio: ["ignore", "ignore", "inherit"] });
  const { hostname, port } = new URL(BACKEND_URL);
  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    envFiles: [],
    assets: outDir,
    bindings: { APP_SECRET: { type: "plain_text", value: "test-only-secret-with-more-than-32-characters" } },
    dev: { persist, server: { hostname, port: Number(port) }, inspector: false, watch: false, logLevel: "error", outboundService: internet as never },
  });
  await worker.ready;
  return () => worker.dispose();
}

/** Everything the Worker may reach outside. Emails land in a file that the tests read. */
async function internet(request: Request) {
  const { hostname } = new URL(request.url);
  const body = await request.text();
  if (hostname === "api.resend.com") {
    if (request.headers.get("authorization") !== "Bearer re_benar") return Response.json({ name: "validation_error" }, { status: 401 });
    appendFileSync(OUTBOX, `${body}\n`);
    return Response.json({ id: crypto.randomUUID() });
  }
  if (hostname === "api.cloudflare.com") {
    if (request.headers.get("authorization") !== `Bearer ${METRICS_TOKEN}`) return new Response(null, { status: 403 });
    const data = body === "SHOW TABLES" ? [{ dataset: "kctflare_api" }]
      : body.includes("AS slot") ? [{ slot: Math.floor((Date.now() / 1000 + 25_200) / (body.includes(", 86400)") ? 86_400 : 3600)), total: 200, failed: 5 }]
      : body.includes("AS p95") ? [{ p95: 42 }]
      : [{ method: "GET", route: "/api/v1/me", total: 20, failed: 5 }];
    return Response.json({ data });
  }
  return new Response(`Unexpected request to ${hostname}`, { status: 599 });
}

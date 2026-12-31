// Runs the hash spike on local workerd and measures it.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { unstable_startWorker } from "wrangler";

const worker = await unstable_startWorker({
  config: "spikes/wrangler.hash.jsonc",
  dev: { server: { port: 0 }, inspector: false, logLevel: "error" },
});
try {
  await worker.ready;
  const { origin } = await worker.url;
  // Async on purpose: the proxy runs in this process, so blocking here would deadlock.
  const child = spawn(process.execPath, ["spikes/measure-hash.mjs", origin], { stdio: "inherit" });
  [process.exitCode] = await once(child, "exit");
} finally {
  await worker.dispose();
}

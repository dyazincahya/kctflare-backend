// Usage: node spikes/run-smtp-tls-local.mjs <wrangler config> <query>...
import { unstable_startWorker } from "wrangler";

const [config, ...queries] = process.argv.slice(2);
const worker = await unstable_startWorker({
  config,
  dev: { server: { port: 0 }, inspector: false, logLevel: "error" },
});
try {
  await worker.ready;
  for (const query of queries) {
    const response = await worker.fetch(`http://spike/?${query}`, { signal: AbortSignal.timeout(12_000) }).catch((error) => error);
    console.log(query, response.status ?? "", response instanceof Error ? response.message : (await response.text()).trim());
  }
} finally {
  await worker.dispose();
}

// Fails if the deployed bundle would hash passwords in JavaScript, which costs seconds of CPU on Workers.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const outdir = mkdtempSync(join(tmpdir(), "kctflare-bundle-"));
try {
  const metafile = join(outdir, "meta.json");
  execFileSync(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "deploy", "--dry-run", "--outdir", outdir, "--metafile", metafile],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const { outputs } = JSON.parse(readFileSync(metafile, "utf8"));
  const included = Object.values(outputs).flatMap(({ inputs }) =>
    Object.entries(inputs).filter(([, { bytesInOutput }]) => bytesInOutput > 0).map(([path]) => path),
  );
  const has = (suffix) => included.some((path) => path.replaceAll("\\", "/").endsWith(suffix));
  if (!has("@better-auth/utils/dist/password.node.mjs") || has("@noble/hashes/scrypt.js"))
    throw new Error("The bundle does not use the native scrypt from node:crypto.");
  console.log(`Native scrypt confirmed in a bundle of ${included.length} modules.`);
} finally {
  rmSync(outdir, { recursive: true, force: true });
}

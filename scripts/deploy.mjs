// Build, database, migrations, then the new version. A failing step stops the rest, so a broken
// migration leaves the running version in place. Extra arguments go to `wrangler deploy`.
import { execFileSync } from "node:child_process";
import { unstable_readConfig } from "wrangler";

const run = (script, args, stdout = "inherit") =>
  execFileSync(process.execPath, [script, ...args], { stdio: ["inherit", stdout, "inherit"], encoding: "utf8" });
const wrangler = (args, stdout) => run("node_modules/wrangler/bin/wrangler.js", args, stdout);

try {
  run("node_modules/vite/bin/vite.js", ["build"]);

  const database = unstable_readConfig({ config: "wrangler.jsonc" }).d1_databases.find(({ binding }) => binding === "DB");
  // Migrations run before the first deploy, so they cannot rely on Wrangler creating the database then.
  if (!database.database_id && !JSON.parse(wrangler(["d1", "list", "--json"], "pipe")).some(({ name }) => name === database.database_name))
    wrangler(["d1", "create", database.database_name, "--location", process.env.D1_LOCATION || "apac", "--update-config=false"]);

  // Without --force a declined prompt counts as success, and the new version would miss its tables.
  wrangler(["d1", "migrations", "apply", "DB", "--remote", "--force"]);
  wrangler(["deploy", ...process.argv.slice(2)]);
} catch (error) {
  // The failed command already explained itself.
  if (!error.status) throw error;
  console.error("\nDeploy dihentikan karena langkah di atas gagal.");
  process.exit(error.status);
}

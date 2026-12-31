// Restores access to the panel. Writes SQL that the owner runs through Wrangler, so it needs no
// running server and no access beyond the owner's own Cloudflare login.
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { hashPassword } from "better-auth/crypto";

const FILE = "admin-recovery.sql";
const { username: input } = parseArgs({ options: { username: { type: "string", default: "admin" } } }).values;
const username = input.toLowerCase();
// Also what keeps the value safe inside the SQL below.
if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
  console.error("Username 3 sampai 30 karakter: huruf, angka, titik, atau garis bawah.");
  process.exit(1);
}

const password = randomBytes(12).toString("base64url");
const id = randomUUID();
const target = `(SELECT id FROM user WHERE username = '${username}')`;
writeFileSync(
  FILE,
  `INSERT INTO user (id, name, email, email_verified, username, role)
  SELECT '${id}', 'Admin', 'admin-${id}@kctflare.invalid', 1, '${username}', 'admin' WHERE NOT EXISTS ${target};
UPDATE user SET role = 'admin', email_verified = 1, banned = 0, ban_reason = NULL, ban_expires = NULL, must_change_password = 1 WHERE username = '${username}';
DELETE FROM session WHERE user_id = ${target};
DELETE FROM account WHERE provider_id = 'credential' AND user_id = ${target};
INSERT INTO account (id, account_id, provider_id, user_id, password)
  SELECT '${randomUUID()}', id, 'credential', id, '${await hashPassword(password)}' FROM user WHERE username = '${username}';
DELETE FROM rate_limit WHERE key LIKE 'admin-session:%';
INSERT INTO audit_log (id, actor_id, actor_name, action, target, outcome, request_id)
  VALUES ('${randomUUID()}', 'recovery', 'skrip pemulihan', 'account.recover', '${username}', 'success', '-');
`,
  { mode: 0o600 },
);

console.log(`${FILE} dibuat. Jalankan salah satu:

  npx wrangler d1 execute DB --local --file ${FILE}
  npx wrangler d1 execute DB --remote --file ${FILE}

Lalu login ke panel dan ganti passwordnya:

  Username: ${username}
  Password sementara: ${password}

Hapus ${FILE} setelah selesai.`);

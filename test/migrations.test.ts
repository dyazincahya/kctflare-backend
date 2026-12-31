import { env } from "cloudflare:workers";
import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import * as schema from "../src/db/schema";
import { migrate, migrations } from "./helpers";

const tables = () =>
  env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>().then(({ results }) => results.map((row) => row.name));

it("creates every table on an empty database and keeps data when run again", async () => {
  const expected = Object.values(schema).filter((value) => is(value, SQLiteTable)).map((table) => getTableName(table as SQLiteTable));
  expect(await tables()).not.toContain("user");

  await migrate();
  expect(await tables()).toEqual(expect.arrayContaining(expected));

  expect((await env.DB.prepare("SELECT username, role, must_change_password FROM user").all()).results).toEqual([
    { username: "admin", role: "admin", must_change_password: 1 },
  ]);

  // The owner replaced the installed admin. Deploying again must not bring it back.
  await env.DB.prepare("DELETE FROM user").run();
  await env.DB.prepare("INSERT INTO user (id, name, email) VALUES ('1', 'n', 'a@example.com')").run();
  await migrate();
  expect(await env.DB.prepare("SELECT group_concat(id) AS ids FROM user").first("ids")).toBe("1");
  expect(await env.DB.prepare("SELECT count(*) AS total FROM d1_migrations").first("total")).toBe(migrations.length);
});

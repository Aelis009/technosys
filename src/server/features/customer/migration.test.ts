import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("all migration SQL applies in order to an empty disposable database", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const directory = new URL("../../../../drizzle/", import.meta.url);
	for (const file of (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort()) {
		const sql = await readFile(new URL(file, directory), "utf8");
		await sandbox.exec(sql);
	}
	const result = await sandbox.query("select indexname from pg_indexes where indexname = 'users_email_normalized_unique'");
	assert.equal(result.rows.length, 1);
});
test("normalized email index migration rejects pre-existing and future case collisions", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const migration = await readFile(new URL("../../../../drizzle/0008_red_lady_deathstrike.sql", import.meta.url), "utf8");
	await sandbox.exec("create table users (email varchar(255)); insert into users values ('Test@example.com'), (' test@EXAMPLE.com ');");
	await assert.rejects(sandbox.exec(migration));
	await sandbox.exec("delete from users where email = ' test@EXAMPLE.com '");
	await sandbox.exec(migration);
	await assert.rejects(sandbox.exec("insert into users values (' TEST@example.com ')"));
	await sandbox.exec("insert into users values (null), (null)");
});

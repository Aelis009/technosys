import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("account type migration preserves identities, rejects ambiguity and enforces separate mobiles", {
	skip: pglite ? undefined : "PGlite not configured",
}, async () => {
	assert.ok(pglite);
	const { PGlite } = await import(pathToFileURL(pglite).href);
	const migration = await readFile(
		new URL("../../drizzle/0007_plain_selene.sql", import.meta.url),
		"utf8",
	);
	const setup = `
		create table users (id text primary key, mobile text, email text);
		create unique index users_mobile_unique on users (mobile) where mobile is not null;
		create unique index users_email_unique on users (email) where email is not null;
		create table roles (id text primary key, name text);
		create table user_roles (user_id text, role_id text);
		create table related (user_id text references users(id), status text);
		insert into roles values ('c','customer'),('t','technician'),('a','admin');
	`;
	for (const assignments of ["", "('u','c'),('u','t')"]) {
		const db = new PGlite();
		try {
			await db.exec(
				setup +
					"insert into users values ('u','9999999999',null);" +
					(assignments ? `insert into user_roles values ${assignments};` : ""),
			);
			await assert.rejects(
				db.exec(`begin; ${migration} commit;`),
				/missing or conflicting/,
			);
		} finally {
			await db.close();
		}
	}
	const db = new PGlite();
	try {
		await db.exec(
			setup +
				`
			insert into users values ('c1','9000000001',null), ('t1','9000000002','tech@example.invalid');
			insert into user_roles values ('c1','c'),('t1','t');
			insert into related values ('t1','pending');
		`,
		);
		await db.exec(`begin; ${migration} commit;`);
		assert.deepEqual(
			(await db.query("select id, account_type from users order by id")).rows,
			[
				{ id: "c1", account_type: "customer" },
				{ id: "t1", account_type: "technician" },
			],
		);
		assert.deepEqual((await db.query("select * from related")).rows, [
			{ user_id: "t1", status: "pending" },
		]);
		await db.exec(
			"insert into users values ('t2','9000000001','other@example.invalid','technician'), ('c2','9000000002',null,'customer')",
		);
		await assert.rejects(
			db.exec(
				"insert into users values ('t3','9000000001','third@example.invalid','technician')",
			),
			/unique/i,
		);
		await assert.rejects(
			db.exec(
				"insert into users values ('t4','9000000003','tech@example.invalid','technician')",
			),
			/unique/i,
		);
	} finally {
		await db.close();
	}
});

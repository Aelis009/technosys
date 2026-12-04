import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { invoiceEmail } from "./email-model.ts";
import { requestInvoiceEmailChallenge, verifyInvoiceEmailChallenge } from "./email.server.ts";

test("normalizes invoice emails and rejects invalid inputs", () => {
	assert.equal(invoiceEmail.parse("  Test@Example.COM "), "test@example.com");
	assert.equal(invoiceEmail.safeParse("not-an-email").success, false);
});
const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("email challenge is owner-bound, limited, single-use and preserves existing email", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`
		create table users (id uuid primary key, account_type text not null, email varchar(255), is_email_verified boolean not null default false, updated_at timestamptz not null default now());
		create unique index users_email_normalized_unique on users(lower(trim(email))) where email is not null;
		create table otp_verifications (id uuid primary key default gen_random_uuid(), user_id uuid, contact_type text not null,
			contact_value varchar(255) not null, purpose text not null, otp_hash text not null,
			expires_at timestamptz not null, verified_at timestamptz, attempts integer not null default 0,
			created_at timestamptz not null default now());
		insert into users values ('00000000-0000-4000-8000-000000000001', 'customer', 'old@example.com', true, now()),
			('00000000-0000-4000-8000-000000000002', 'customer', 'taken@example.com', true, now());
	`);
	const client = new pg.Client();
	Object.assign(client, { query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
		sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value } }) });
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	const owner = "00000000-0000-4000-8000-000000000001";
	const other = "00000000-0000-4000-8000-000000000002";
	let code = "";
	const send = async (_email: string, value: string) => { code = value; };
	await requestInvoiceEmailChallenge(db, owner, "new@example.com", "secret", send);
	await assert.rejects(requestInvoiceEmailChallenge(db, owner, "new@example.com", "secret", send), /wait/);
	await assert.rejects(verifyInvoiceEmailChallenge(db, other, "new@example.com", code, "secret"), /No valid/);
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "other@example.com", code, "secret"), /No valid/);
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "new@example.com", code === "000000" ? "000001" : "000000", "secret"), /Incorrect/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "old@example.com");
	await verifyInvoiceEmailChallenge(db, owner, "new@example.com", code, "secret");
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "new@example.com", code, "secret"), /No valid/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "new@example.com");
	await sandbox.exec("update otp_verifications set created_at = now() - interval '2 minutes'");
	await requestInvoiceEmailChallenge(db, owner, "taken@example.com", "secret", send);
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "taken@example.com", code, "secret"), /already in use/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "new@example.com");
	const wrong = code === "000000" ? "000001" : "000000";
	for (let i = 0; i < 5; i++) {
		await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "taken@example.com", wrong, "secret"), /Incorrect/);
	}
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "taken@example.com", code, "secret"), /Too many/);
	await sandbox.exec("update otp_verifications set created_at = now() - interval '2 minutes'");
	await requestInvoiceEmailChallenge(db, owner, "expired@example.com", "secret", send);
	await sandbox.exec("update otp_verifications set expires_at = now() - interval '1 second' where contact_value = 'expired@example.com'");
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "expired@example.com", code, "secret"), /No valid/);
	await sandbox.exec("update otp_verifications set created_at = now() - interval '2 minutes'");
	await assert.rejects(requestInvoiceEmailChallenge(db, owner, "failed@example.com", "secret", async () => { throw new Error("smtp"); }), /Could not send/);
	await assert.rejects(verifyInvoiceEmailChallenge(db, owner, "failed@example.com", code, "secret"), /No valid/);
});

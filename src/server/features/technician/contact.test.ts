import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { hashPassword } from "../../auth/password.ts";
import { contactRequestSchema } from "./contactModel.ts";
import { issueTechnicianContactChallenge, completeTechnicianContactChallenge } from "./contact.server.ts";

test("contact values are normalized and reject unexpected fields", () => {
	assert.equal(contactRequestSchema.parse({ kind: "email", target: " A@Example.COM ", password: "password" }).target, "a@example.com");
	assert.equal(contactRequestSchema.parse({ kind: "mobile", target: "+919876543210" }).target, "9876543210");
	assert.equal(contactRequestSchema.safeParse({ kind: "mobile", target: "9876543210", userId: "someone-else" }).success, false);
});

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("contact challenges bind owner, purpose and target, require password, and commit once", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`
		create table users (id uuid primary key, account_type text not null, password_hash text, email text, mobile text,
			is_active boolean not null default true, is_email_verified boolean not null default false, is_mobile_verified boolean not null default false, updated_at timestamptz not null default now());
		create unique index users_email_normalized_unique on users(lower(trim(email))) where email is not null;
		create unique index users_mobile_account_type_unique on users(mobile,account_type) where mobile is not null;
		create table technician_profiles (id uuid primary key default gen_random_uuid(), user_id uuid not null unique, active_status text not null default 'active', archived_at timestamptz);
		create table login_attempts (id uuid primary key default gen_random_uuid(), identifier varchar(255) not null unique, attempts integer not null default 0, blocked_until timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
		create table otp_verifications (id uuid primary key default gen_random_uuid(), user_id uuid, contact_type text not null, contact_value text not null, purpose text not null, otp_hash text not null, expires_at timestamptz not null, verified_at timestamptz, attempts integer not null default 0, created_at timestamptz not null default now());
	`);
	const password = await hashPassword("correct-password");
	const owner = "00000000-0000-4000-8000-000000000001", other = "00000000-0000-4000-8000-000000000002";
	await sandbox.query("insert into users(id,account_type,password_hash,email,mobile) values ($1,'technician',$3,'old@example.com','9876543210'),($2,'technician',$3,'taken@example.com','9876543211')", [owner, other, password]);
	await sandbox.query("insert into technician_profiles(user_id) values ($1),($2)", [owner, other]);
	const client = new pg.Client();
	Object.assign(client, { query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
		sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value } }) });
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	let code = "";
	const mock = { send: async (_target: string, value: string) => { code = value; return null; }, check: async () => false };
	const email = { kind: "email" as const, target: "new@example.com", password: "correct-password" };
	await assert.rejects(issueTechnicianContactChallenge(db, owner, { ...email, password: "wrong" }, "secret", mock), /password/);
	await issueTechnicianContactChallenge(db, owner, email, "secret", mock);
	await assert.rejects(issueTechnicianContactChallenge(db, other, email, "secret", mock), /wait/);
	const input = { kind: "email" as const, target: email.target, code };
	await assert.rejects(completeTechnicianContactChallenge(db, other, input, "secret", mock), /No valid/);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { ...input, kind: "mobile" }, "secret", mock), /No valid/);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { ...input, target: "other@example.com" }, "secret", mock), /No valid/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "old@example.com");
	await completeTechnicianContactChallenge(db, owner, input, "secret", mock);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, input, "secret", mock), /No valid/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "new@example.com");
	const mobile = { kind: "mobile" as const, target: "9876543212" };
	await issueTechnicianContactChallenge(db, owner, mobile, "secret", mock);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { ...mobile, code: code === "000000" ? "000001" : "000000" }, "secret", mock), /Incorrect/);
	assert.equal((await sandbox.query("select mobile from users where id=$1", [owner])).rows[0].mobile, "9876543210");
	await completeTechnicianContactChallenge(db, owner, { ...mobile, code }, "secret", mock);
	assert.equal((await sandbox.query("select mobile from users where id=$1", [owner])).rows[0].mobile, "9876543212");
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	await issueTechnicianContactChallenge(db, owner, { ...email, target: "taken@example.com" }, "secret", mock);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "email", target: "taken@example.com", code }, "secret", mock), /already in use/);
	assert.equal((await sandbox.query("select email from users where id=$1", [owner])).rows[0].email, "new@example.com");
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	await issueTechnicianContactChallenge(db, owner, { ...email, target: "expired@example.com" }, "secret", mock);
	await sandbox.exec("update otp_verifications set expires_at=now()-interval '1 second' where contact_value='expired@example.com'");
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "email", target: "expired@example.com", code }, "secret", mock), /No valid/);
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	await assert.rejects(issueTechnicianContactChallenge(db, owner, { ...email, target: "failed@example.com" }, "secret", {
		...mock, send: async () => { throw new Error("provider failed"); },
	}), /Could not send/);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "email", target: "failed@example.com", code }, "secret", mock), /No valid/);
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	await issueTechnicianContactChallenge(db, owner, { ...email, target: "stale@example.com" }, "secret", mock);
	await sandbox.query("update users set password_hash=$1 where id=$2", [await hashPassword("new-password"), owner]);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "email", target: "stale@example.com", code }, "secret", mock), /Incorrect/);
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	const remote = { send: async () => "VE01234567890123456789012345678901", check: async (target: string, candidate: string, sid: string) =>
		target === "9876543213" && candidate === "123456" && sid === "VE01234567890123456789012345678901" };
	await issueTechnicianContactChallenge(db, owner, { kind: "mobile", target: "9876543213" }, "secret", remote);
	await completeTechnicianContactChallenge(db, owner, { kind: "mobile", target: "9876543213", code: "123456" }, "secret", remote);
	assert.equal((await sandbox.query("select mobile from users where id=$1", [owner])).rows[0].mobile, "9876543213");
	await sandbox.exec("update otp_verifications set created_at=now()-interval '2 minutes'");
	await issueTechnicianContactChallenge(db, owner, { kind: "mobile", target: "9876543214" }, "secret", mock);
	const wrong = code === "000000" ? "000001" : "000000";
	for (let i = 0; i < 5; i++) await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "mobile", target: "9876543214", code: wrong }, "secret", mock), /Incorrect/);
	await assert.rejects(completeTechnicianContactChallenge(db, owner, { kind: "mobile", target: "9876543214", code }, "secret", mock), /Too many/);
	for (let i = 0; i < 5; i++) await assert.rejects(issueTechnicianContactChallenge(db, other, { ...email, target: "fresh@example.com", password: "wrong" }, "secret", mock), /password/);
	await assert.rejects(issueTechnicianContactChallenge(db, other, { ...email, target: "fresh@example.com" }, "secret", mock), /Too many password/);
});

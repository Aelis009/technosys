import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { fromCrossJSON, toJSON } from "seroval";
import { createServer, type Plugin } from "vite";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { hashPassword } from "../../auth/password.ts";
import { applyTechnicianControl } from "./technician-controls.server.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("archived and suspended technician HTTP security with disposable database", { skip: pglite ? undefined : "PGlite unavailable" }, async (t) => {
	for (const [key, value] of Object.entries({ DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused", JWT_SECRET: "test-secret-not-real-xxxxxxxxxxxxxxxxxxxx", OTP_SECRET: "test-secret-not-real-xxxxxxxxxxxxxxxxxxxx", NODE_ENV: "test" })) {
		const old = process.env[key]; process.env[key] = value;
		t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
	}
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const dir = new URL("../../../../drizzle/", import.meta.url);
	for (const file of (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) await sandbox.exec(await readFile(new URL(file, dir), "utf8"));
	const tech = "00000000-0000-4000-8000-000000000001", profile = "00000000-0000-4000-8000-000000000002", customer = "00000000-0000-4000-8000-000000000003", admin = "00000000-0000-4000-8000-000000000004";
	const password = "Synthetic-Password-123";
	await sandbox.query("insert into users(id,account_type,email,mobile,name,password_hash) values ($1,'technician','tech@example.invalid','9999999999','Tech',$3),($2,'customer','customer@example.invalid','9999999999','Customer',null)", [tech, customer, await hashPassword(password)]);
	await sandbox.query("insert into users(id,account_type,email) values ($1,'admin','admin@example.invalid')", [admin]);
	await sandbox.query("insert into technician_profiles(id,user_id,verification_status,active_status,suspension_reason) values ($1,$2,'approved','suspended','Safety review')", [profile, tech]);
	await sandbox.query("insert into roles(name) values ('technician'),('customer') on conflict do nothing");
	await sandbox.query("insert into user_roles(user_id,role_id) select $1::uuid,id from roles where name='technician' union all select $2::uuid,id from roles where name='customer'", [tech, customer]);
	const token = (ch: string) => ch.repeat(43);
	const hash = (value: string) => createHash("sha256").update(value).digest("hex");
	await sandbox.query("insert into sessions(user_id,token_hash,expires_at,revoked_at) values ($1,$3,now()+interval '1 day',null),($1,$4,now()+interval '1 day',now()),($2,$5,now()+interval '1 day',null)", [tech, customer, hash(token("a")), hash(token("b")), hash(token("c"))]);
	const client = new pg.Client();
	Object.assign(client, { query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) => sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (v: string) => v } }) });
	const database = drizzle(client, { schema: { ...schema, ...relations } });
	const shared = globalThis as typeof globalThis & { __controlsDb?: unknown; __resetSent?: string[] };
	shared.__controlsDb = database; shared.__resetSent = [];
	t.after(() => { delete shared.__controlsDb; delete shared.__resetSent; });
	const mocks: Plugin = { name: "controls-disposable-db", enforce: "pre", transform(_code, id) {
		const path = id.replaceAll("\\", "/").split("?")[0];
		if (path.endsWith("/src/db/index.ts")) return "export const db = globalThis.__controlsDb; export async function closeDb() {}";
		if (path.endsWith("/src/server/auth/passwordResetEmail.server.ts")) return "export function createResetEmailSender() { return async (to, code) => { globalThis.__resetSent.push(to + ':' + code); }; }";
	} };
	const vite = await createServer({ configFile: false, resolve: { tsconfigPaths: true }, plugins: [mocks, tanstackStart(), viteReact()], server: { host: "127.0.0.1", port: 0 } });
	t.after(() => vite.close()); await vite.listen();
	const base = vite.resolvedUrls?.local[0]; assert.ok(base);
	const origin = new URL(base).origin;
	async function ids(path: string) {
		const response = await fetch(new URL(path, base)); assert.equal(response.status, 200);
		return [...(await response.text()).matchAll(/createClientRpc\(["']([A-Za-z0-9_-]+)["']\)/g)].map((m) => m[1]);
	}
	const profileIds = await ids("/src/server/features/technician/profile.ts");
	const staffIds = await ids("/src/server/auth/staffLogin.ts");
	const resetIds = await ids("/src/server/auth/passwordReset.ts");
	const logoutIds = await ids("/src/server/features/admin/auth.ts");
	const [sessionStatusId, authStateId] = await ids("/src/server/auth/state.ts");
	assert.deepEqual([profileIds.length, staffIds.length, resetIds.length, logoutIds.length], [3, 1, 3, 2]);
	assert.ok(sessionStatusId && authStateId);
	async function post(id: string, data: unknown, cookie = "") {
		const response = await fetch(new URL(`/_serverFn/${id}`, base), { method: "POST", headers: { origin, cookie, "content-type": "application/json", "x-tsr-serverfn": "true" }, body: JSON.stringify(toJSON({ data })) });
		return { response, body: await response.text() };
	}
	async function get(id: string, cookie: string) {
		const response = await fetch(new URL(`/_serverFn/${id}`, base), { headers: { origin, cookie, "x-tsr-serverfn": "true" } });
		return { response, body: await response.text() };
	}
	const cookie = (ch: string) => `technosys_session=${token(ch)}`;
	const state = await get(authStateId, cookie("a"));
	assert.match(state.body, /suspended/); assert.match(state.body, /Safety review/);
	const own = await get(profileIds[0], cookie("a")); assert.match(own.body, /Tech/);
	for (const route of ["/technician/status", "/technician/profile"]) {
		const response: Response = await fetch(new URL(route, base), { headers: { cookie: cookie("a") } });
		assert.equal(response.status, 200); assert.match(await response.text(), /Safety review/);
	}
	const save = await post(profileIds[1], { name: "Changed", gender: "", dateOfBirth: "", addressLine: "Road", area: "Area", city: "City", state: "State", pincode: "395001" }, cookie("a"));
	assert.match(save.body, /permission/);
	const photo = await fetch(new URL(`/api/technician/profile-photo/${profile}`, base), { method: "DELETE", headers: { origin, cookie: cookie("a") } });
	assert.equal(photo.status, 403);
	const identity = await fetch(new URL("/api/technician/identity-replacement", base), { method: "POST", headers: { origin, cookie: cookie("a") }, body: new FormData() });
	assert.equal(identity.status, 403);
	const suspendedLogin = await post(staffIds[0], { email: "tech@example.invalid", password });
	assert.equal(suspendedLogin.response.status, 200); assert.match(suspendedLogin.body, /suspended/);
	const activeCookie = suspendedLogin.response.headers.getSetCookie().find((value) => value.startsWith("technosys_session="))?.split(";")[0];
	assert.ok(activeCookie);
	assert.match((await get(sessionStatusId, cookie("a"))).body, /replacedAccount/);
	assert.match((await get(authStateId, activeCookie)).body, /authenticated/);
	const issue = await post(resetIds[0], { email: "tech@example.invalid" }); assert.equal(issue.response.status, 200);
	assert.equal(shared.__resetSent?.length, 1);
	const code = shared.__resetSent![0].split(":")[1]; assert.match(code, /^\d{6}$/);
	const verify = await post(resetIds[1], { email: "tech@example.invalid", code });
	const envelope = fromCrossJSON<{ result: { proof: string } }>(JSON.parse(verify.body), {});
	const proof = envelope.result.proof; assert.match(proof, /^[A-Za-z0-9_-]{43}$/);
	const logout = await post(logoutIds[1], undefined, cookie("a")); assert.equal(logout.response.status, 200); assert.match(logout.body, /success/);
	assert.equal((await applyTechnicianControl(database, admin, { technicianId: profile, action: "archive", reason: "Archive" })).success, true);
	assert.match((await get(authStateId, activeCookie)).body, /guest/);
	const old = await get(authStateId, cookie("b")); assert.match(old.body, /guest/);
	assert.ok((await sandbox.query("select revoked_at from sessions where token_hash=$1", [hash(token("b"))])).rows[0].revoked_at);
	await sandbox.query("insert into sessions(user_id,token_hash,expires_at) values ($1,$2,now()+interval '1 day')", [tech, hash(token("d"))]);
	assert.match((await get(authStateId, cookie("d"))).body, /guest/);
	assert.ok((await sandbox.query("select revoked_at from sessions where token_hash=$1", [hash(token("d"))])).rows[0].revoked_at);
	const customerState = await get(authStateId, cookie("c")); assert.match(customerState.body, /customer/); assert.match(customerState.body, /Customer/);
	const login = await post(staffIds[0], { email: "tech@example.invalid", password });
	assert.match(login.body, /Invalid email or password/);
	const complete = await post(resetIds[2], { email: "tech@example.invalid", proof, password: "Another-Synthetic-Password-123" });
	assert.equal(complete.response.status, 200);
	assert.equal(fromCrossJSON<{ result: { ok: boolean } }>(JSON.parse(complete.body), {}).result.ok, false);
	await sandbox.query("update otp_verifications set created_at=now()-interval '2 hours' where user_id=$1", [tech]);
	const reset = await post(resetIds[0], { email: "tech@example.invalid" }); assert.equal(reset.response.status, 200);
	assert.equal(shared.__resetSent?.length, 1);
	assert.equal((await sandbox.query("select count(*)::int n from otp_verifications where user_id=$1", [tech])).rows[0].n, 1);
});

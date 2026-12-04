import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { reserveCustomerGeocode } from "./address-lookup.server.ts";
import { customerPinSchema } from "./address-lookup.ts";

test("customer pin validation requires a bounded numeric coordinate pair", () => {
	assert.equal(customerPinSchema.safeParse({ lat: 21.1, lon: 72.8 }).success, true);
	for (const pin of [{ lat: 91, lon: 0 }, { lat: 0 }, { lat: 0, lon: -181 }, { lat: 0, lon: 0, userId: "other" }]) assert.equal(customerPinSchema.safeParse(pin).success, false);
});

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("customer geocode quota is per owner and stores no coordinates", { skip: pglite ? undefined : "PGlite not configured" }, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`create table login_attempts (id uuid primary key default gen_random_uuid(), identifier varchar(255) not null unique, attempts integer not null default 0, blocked_until timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());`);
	const client = new pg.Client();
	Object.assign(client, { query: (config: { text: string; rowMode?: "array" }, params: unknown[]) => sandbox.query(config.text, params ?? [], { rowMode: config.rowMode }) });
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	for (let n = 0; n < 30; n++) assert.equal(await reserveCustomerGeocode(db, "owner-one"), true);
	assert.equal(await reserveCustomerGeocode(db, "owner-one"), false);
	assert.equal(await reserveCustomerGeocode(db, "owner-two"), true);
	await sandbox.exec("update login_attempts set updated_at = now() - interval '2 minutes'");
	assert.equal(await reserveCustomerGeocode(db, "owner-one"), true);
	const rows = (await sandbox.query("select identifier, attempts from login_attempts")).rows;
	assert.equal(rows.length, 2);
	assert.ok(rows.every((row: { identifier: string }) => /^customer-geocode:[0-9a-f]{64}$/.test(row.identifier)));
});

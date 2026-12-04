import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { customerAddressSchema } from "./address-model.ts";
import { mutateCustomerAddress } from "./addresses.server.ts";

const valid = { label: "Home", addressLine: "Road", area: "", city: "Surat", state: "Gujarat", pincode: "395001", latitude: "", longitude: "", isDefault: false };
test("validates address fields, coordinates and PIN", () => {
	assert.equal(customerAddressSchema.parse({ ...valid, label: " Home " }).label, "Home");
	for (const input of [
		{ ...valid, pincode: "012345" }, { ...valid, city: " " },
		{ ...valid, latitude: "10" }, { ...valid, latitude: "91", longitude: "1" },
		{ ...valid, latitude: "1.00000000", longitude: "1" }, { ...valid, extra: "x" },
	]) assert.equal(customerAddressSchema.safeParse(input).success, false);
});

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("address writes scope owners and atomically maintain one default", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`
		create table users (id uuid primary key, account_type text not null);
		create table addresses (
			id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id),
			label varchar(50) not null, address_line varchar(550) not null, house_number varchar(100), street varchar(255),
			area varchar(150), city varchar(100) not null, state varchar(100) not null, pincode varchar(15) not null,
			latitude numeric(10,7), longitude numeric(10,7), is_default boolean not null default false,
			created_at timestamptz not null default now(), updated_at timestamptz not null default now()
		);
		create unique index addresses_default on addresses(user_id) where is_default;
		insert into users values ('00000000-0000-4000-8000-000000000001', 'customer'),
			('00000000-0000-4000-8000-000000000002', 'customer'),
			('00000000-0000-4000-8000-000000000003', 'technician');
	`);
	const client = new pg.Client();
	Object.assign(client, { query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
		sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value } }) });
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	const owner = "00000000-0000-4000-8000-000000000001";
	const other = "00000000-0000-4000-8000-000000000002";
	await mutateCustomerAddress(db, owner, { kind: "save", data: valid });
	await mutateCustomerAddress(db, owner, { kind: "save", data: { ...valid, label: "Work", isDefault: true } });
	await mutateCustomerAddress(db, other, { kind: "save", data: valid });
	const list = async () => (await sandbox.query("select id, label, is_default from addresses where user_id = $1 order by label", [owner])).rows;
	let rows = await list();
	assert.equal(rows.length, 2);
	assert.equal(rows.find((row: any) => row.label === "Work").is_default, true);
	const home = rows.find((row: any) => row.label === "Home").id;
	const work = rows.find((row: any) => row.label === "Work").id;
	await assert.rejects(mutateCustomerAddress(db, other, { kind: "delete", id: work }), /Address not found/);
	await assert.rejects(mutateCustomerAddress(db, "00000000-0000-4000-8000-000000000003", { kind: "save", data: valid }), /Customer account not found/);
	await mutateCustomerAddress(db, owner, { kind: "default", id: home });
	await mutateCustomerAddress(db, owner, { kind: "delete", id: home });
	rows = await list();
	assert.equal(rows.length, 1);
	assert.equal(rows[0].is_default, true);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as relations from "../../../db/relations.ts";
import * as schema from "../../../db/schema.ts";
import {
	customerPageSize,
	customerSearchPattern,
	getCustomerPage,
	maxCustomerSearchLength,
	parseCustomerSearch,
} from "./admin-model.ts";
import { loadAdminCustomers } from "./admin-request.server.ts";
import { listAdminCustomers } from "./admin-store.server.ts";

class AuthenticationError extends Error {
	readonly status = 401;
}

class AuthorizationError extends Error {
	readonly status = 403;
}

test("normalizes URL filters and bounds pages", () => {
	assert.deepEqual(
		parseCustomerSearch({ q: 380001, status: "all", page: "02" }),
		{
			q: "380001",
			status: undefined,
			page: 2,
		},
	);
	assert.deepEqual(
		parseCustomerSearch({ q: "\0 \t", status: "active", page: 1e30 }),
		{ q: undefined, status: undefined, page: undefined },
	);
	assert.equal(
		parseCustomerSearch({ q: "x".repeat(120) }).q?.length,
		maxCustomerSearchLength,
	);
	assert.equal(
		parseCustomerSearch({ status: "incomplete" }).status,
		"incomplete",
	);
	assert.equal(customerSearchPattern("%_\\"), String.raw`%\%\_\\%`);
	assert.deepEqual(getCustomerPage(0, 50), { page: 1, offset: 0 });
	assert.deepEqual(getCustomerPage(21, 50), {
		page: 2,
		offset: customerPageSize,
	});
});

test("requires an admin before querying customers and limits the admin identity projection", async () => {
	const auth = { AuthenticationError, AuthorizationError };
	for (const [failure, status] of [
		[new AuthenticationError(), "guest"],
		[new AuthorizationError(), "forbidden"],
	] as const) {
		const result = await loadAdminCustomers(
			{},
			{
				getAuth: async () => ({
					...auth,
					requireRole: async (role) => {
						assert.equal(role, "admin");
						throw failure;
					},
				}),
				list: async () =>
					assert.fail("unauthorized callers must not query the list"),
			},
		);
		assert.deepEqual(result, { status });
	}
	const data = {
		rows: [],
		counts: { total: 0, complete: 0, incomplete: 0 },
		totalItems: 0,
		page: 1,
	};
	assert.deepEqual(
		await loadAdminCustomers(
			{ status: "complete" },
			{
				getAuth: async () => ({
					...auth,
					requireRole: async (role) => {
						assert.equal(role, "admin");
						return {
							id: "admin-id",
							name: null,
							roles: ["admin"],
							email: "staff@example.invalid",
							mobile: "8888800000",
						};
					},
				}),
				list: async (search) => {
					assert.deepEqual(search, { status: "complete" });
					return data;
				},
			},
		),
		{
			status: "admin",
			user: { id: "admin-id", name: "Administrator", roles: ["admin"] },
			list: data,
		},
	);
});

interface PgQuery {
	text: string;
	rowMode?: "array";
}

function testDatabase(
	query: (config: PgQuery, params: unknown[]) => Promise<{ rows: unknown[] }>,
) {
	// Run the production Drizzle query builder without opening a pg connection.
	const client = new pg.Client();
	Object.assign(client, { query });
	return drizzle(client, { schema: { ...schema, ...relations } });
}

test("uses a read-only snapshot, parameterized search, and SQL paging with a minimal projection", async () => {
	const statements: Array<{ text: string; params: unknown[] }> = [];
	const database = testDatabase(async ({ text }, params) => {
		statements.push({ text, params });
		if (text.startsWith("select count(*),")) return { rows: [["42", "30"]] };
		if (text.startsWith("select count(*)")) return { rows: [["22"]] };
		if (text.startsWith('select "id",')) {
			return {
				rows: [
					[
						"one",
						"Customer",
						null,
						"123",
						null,
						false,
						"2025-04-02 19:00:00+00",
					],
				],
			};
		}
		return { rows: [] };
	});
	const result = await listAdminCustomers(
		{ q: "%%", status: "incomplete", page: 999 },
		database,
	);
	assert.equal(
		statements[0]?.text,
		"begin isolation level repeatable read read only",
	);
	assert.equal(statements.at(-1)?.text, "commit");
	const [summary, filtered, rows] = statements.slice(1, -1);
	assert.deepEqual(summary.params, ["customer", "customer"]);
	for (const statement of [summary, filtered, rows]) {
		assert.match(statement.text, /"users"\."is_mobile_verified"/);
		assert.match(statement.text, /"users"\."is_email_verified"/);
		assert.match(statement.text, /"addresses"\."user_id" = "users"\."id"/);
	}
	assert.equal(filtered.params.includes(String.raw`%\%\%%`), true);
	assert.doesNotMatch(filtered.text, /%%/);
	assert.match(
		rows.text,
		/order by "users"\."created_at" desc, "users"\."id" asc limit \$\d+ offset \$\d+$/,
	);
	assert.deepEqual(rows.params.slice(-2), [customerPageSize, customerPageSize]);
	assert.doesNotMatch(
		rows.text,
		/password_hash|token_hash|is_active|latitude|longitude|updated_at/,
	);
	assert.deepEqual(result, {
		counts: { total: 42, complete: 30, incomplete: 12 },
		totalItems: 22,
		page: 2,
		rows: [
			{
				id: "one",
				name: "Customer",
				email: null,
				mobile: "123",
				address: null,
				isComplete: false,
				registeredAt: "2025-04-02T19:00:00.000Z",
			},
		],
	});
});

interface Sandbox {
	exec(sql: string): Promise<unknown>;
	query(
		sql: string,
		params: unknown[],
		config: {
			rowMode?: "array";
			parsers: Record<number, (value: string) => string>;
		},
	): Promise<{ rows: unknown[] }>;
	close(): Promise<void>;
}

// Optional PostgreSQL/WASM integration test (no env import, socket, or configured DB).
// Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to a separately installed PGlite dist/index.js.
const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("classifies, searches and pages synthetic customer rows in disposable PostgreSQL", {
	skip: pglite ? undefined : "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to enable",
}, async (t) => {
	assert.ok(pglite);
	const { PGlite } = (await import(pathToFileURL(pglite).href)) as {
		PGlite: new () => Sandbox;
	};
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`
		create table users (id text primary key, name varchar(100), email varchar(255),
			mobile varchar(20), created_at timestamptz not null, is_active boolean default true,
			account_type text not null default 'customer',
			is_mobile_verified boolean not null default false,
			is_email_verified boolean not null default false);
		create table roles (id text primary key, name text not null);
		create table user_roles (user_id text not null, role_id text not null);
		create table addresses (id text primary key, user_id text not null, label text not null default 'Home',
			address_line varchar(550) not null default '', house_number varchar(100), street varchar(255), area varchar(150),
			city varchar(100) not null, state varchar(100) not null default '', pincode varchar(15) not null,
			is_default boolean not null default false, created_at timestamptz not null default now());
		insert into roles values ('c', 'customer'), ('a', 'admin'), ('t', 'technician');
		insert into users (id, name, email, mobile, created_at) values
			('legacy', 'Anita % Rao', null, '9000000001', '2025-01-04'),
			('street', 'Ravi', 'ravi@example.invalid', '9000000002', '2025-01-03'),
			('blank', E' \\t\\n ', 'blank@example.invalid', '9000000003', '2025-01-02'),
			('pin', 'Pin Missing', null, '9000000004', '2025-01-01'),
			('partial', 'Partial', null, '9000000005', '2025-01-01'),
			('staff', 'Staff', null, '9000000006', '2025-02-01'),
			('tech', 'Tech', null, '9000000007', '2025-02-01'),
			('unassigned', 'Unassigned', null, '9000000008', '2025-02-01');
		update users set is_active = false where id = 'legacy';
		update users set email = 'legacy@example.invalid' where id = 'legacy';
		update users set is_mobile_verified = true, is_email_verified = true where id in ('legacy', 'street');
		update users set account_type = 'admin' where id = 'staff';
		update users set account_type = 'technician' where id = 'tech';
		insert into user_roles values ('legacy','c'), ('street','c'), ('blank','c'), ('pin','c'),
			('partial','c'), ('staff','c'), ('staff','a'), ('tech','t');
		insert into addresses (id, user_id, label, address_line, street, city, state, pincode, is_default) values
			('legacy-1', 'legacy', 'Primary', ' Old Lane ', null, ' Surat ', 'Gujarat', ' 395001 ', false),
			('legacy-2', 'legacy', 'Default', ' Wrong PIN ', null, 'Surat', 'Gujarat', '399', true),
			('legacy-3', 'legacy', 'Office', ' Work Road ', null, 'Surat', 'Gujarat', '395002', false),
			('street-1', 'street', 'Home', '', ' Main Street ', 'Ahmedabad', '', '380001', true),
			('blank-1', 'blank', 'Home', 'Road 2', null, 'Surat', '', '395001', true),
			('pin-1', 'pin', 'Home', 'Road 3', null, 'Surat', '', '000000', true),
			('partial-1', 'partial', 'Home', 'Road 4', null, '   ', '', '395001', true),
			('partial-2', 'partial', 'Other', '', null, 'Surat', '', '395001', false),
			('staff-1', 'staff', 'Home', 'Road 5', null, 'Surat', '', '395001', true);
		insert into users (id, name, mobile, created_at)
			select 'extra-' || n, 'Customer ' || n, '88888' || n, '2024-01-01' from generate_series(1, 20) as n;
		insert into user_roles select id, 'c' from users where id like 'extra-%';
	`);
	const database = testDatabase(({ text, rowMode }, params) =>
		sandbox.query(text, params ?? [], {
			rowMode,
			parsers: { 1184: (value) => value },
		}),
	);
	const all = await listAdminCustomers({}, database);
	assert.deepEqual(all.counts, { total: 25, complete: 2, incomplete: 23 });
	assert.equal(all.totalItems, 25);
	assert.equal(all.rows.length, 20);
	assert.deepEqual(
		all.rows.slice(0, 5).map((row) => [row.id, row.isComplete]),
		[
			["legacy", true],
			["street", true],
			["blank", false],
			["partial", false],
			["pin", false],
		],
	);
	assert.equal(all.rows[0]?.email, "legacy@example.invalid");
	assert.equal(all.rows[0]?.address, "Old Lane, Surat, Gujarat, 395001");
	assert.equal(all.rows[1]?.address, "Main Street, Ahmedabad, 380001");
	assert.equal(all.rows[2]?.name, null);
	assert.equal(
		all.rows.some((row) => row.id === "staff" || row.id === "tech"),
		false,
	);
	const last = await listAdminCustomers({ page: 999 }, database);
	assert.equal(last.page, 2);
	assert.equal(last.rows.length, 5);
	assert.equal(
		new Set([...all.rows, ...last.rows].map((row) => row.id)).size,
		25,
	);
	assert.deepEqual(
		(await listAdminCustomers({ status: "complete" }, database)).rows.map(
			(row) => row.id,
		),
		["legacy", "street"],
	);
	assert.equal(
		(await listAdminCustomers({ status: "incomplete" }, database)).totalItems,
		23,
	);

	for (const [q, id] of [
		["anita", "legacy"],
		["RAVI@EXAMPLE", "street"],
		["00000001", "legacy"],
		["Work Road", "legacy"],
		["380001", "street"],
		["%", "legacy"],
		["_", undefined],
	] as const) {
		const list = await listAdminCustomers({ q }, database);
		assert.deepEqual(
			list.rows.map((row) => row.id),
			id ? [id] : [],
			q,
		);
		assert.deepEqual(list.counts, all.counts, q);
	}
	const empty = await listAdminCustomers(
		{ q: "work road", status: "incomplete", page: 20 },
		database,
	);
	assert.deepEqual(empty, {
		rows: [],
		totalItems: 0,
		page: 1,
		counts: all.counts,
	});
	await sandbox.exec("update users set is_email_verified = false where id = 'legacy'");
	assert.deepEqual((await listAdminCustomers({ status: "complete" }, database)).rows.map((row) => row.id), ["street"]);
	await sandbox.exec("update users set is_mobile_verified = false where id = 'street'");
	assert.equal((await listAdminCustomers({}, database)).counts.complete, 0);
});

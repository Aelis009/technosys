import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as relations from "../../../db/relations.ts";
import * as schema from "../../../db/schema.ts";
import { readTechnicianAnalytics } from "./technician-analytics.server.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;

test("technician analytics isolate all metrics and use the correct IST event dates", {
	skip: pglite ? undefined : "PGlite not configured",
}, async (t) => {
	assert.ok(pglite);
	const { PGlite } = await import(pathToFileURL(pglite).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const migrationDir = new URL("../../../../drizzle/", import.meta.url);
	for (const file of (await readdir(migrationDir)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort()) {
		await sandbox.exec(await readFile(new URL(file, migrationDir), "utf8"));
	}
	const client = new pg.Client();
	Object.assign(client, {
		query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
			sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value } }),
	});
	const database = drizzle(client, { schema: { ...schema, ...relations } });
	const [customer, ownerUser, otherUser, owner, other, category, ownService, otherService, address] =
		Array.from({ length: 9 }, () => randomUUID());
	await sandbox.query(`insert into users(id, account_type, name, mobile) values
		($1, 'customer', 'Customer', '+919999900001'), ($2, 'technician', 'Owner', '+919999900002'),
		($3, 'technician', 'Other technician', '+919999900003')`, [customer, ownerUser, otherUser]);
	await sandbox.query(`insert into technician_profiles(id, user_id, verification_status, active_status)
		values ($1, $2, 'approved', 'active'), ($3, $4, 'approved', 'active')`, [owner, ownerUser, other, otherUser]);
	await sandbox.query("insert into technician_wallets(technician_id, balance) values ($1, 7.5), ($2, 40)", [owner, other]);
	await sandbox.query("insert into service_categories(id, name) values ($1, 'Electrical')", [category]);
	await sandbox.query(`insert into sub_service_categories(id, category_id, name, description, coins_required)
		values ($1, $3, 'Fan Repair', 'Repair', 1), ($2, $3, 'Switchboard Repair', 'Repair', 1)`, [ownService, otherService, category]);

	async function book({
		name, technician = owner, subservice = ownService, status = "completed", slotHour = 11,
		created, captured, closed = null, charge = 12000, coins = 1.25, unconfirmed = false, amount = charge,
	}: {
		name: string; technician?: string; subservice?: string; status?: string; slotHour?: number;
		created: string; captured: string; closed?: string | null; charge?: number; coins?: number;
		unconfirmed?: boolean; amount?: number;
	}) {
		const id = randomUUID();
		await sandbox.query(`insert into customer_booking_requests(
			id, customer_id, address_id, subcategory_id, category_name, service_name, service_description,
			service_charge_paise, coins_required, address_snapshot, slot_date, slot_hour, status, created_at, expires_at, closed_at
		) values ($1, $2, $3, $4, 'Electrical', $5, 'Repair', $6, $7, '{}', '2026-12-10', $8, $9, $10,
			$10::timestamptz + interval '15 minutes', $11)`,
		[id, customer, address, subservice, name, charge, coins, slotHour, status, created, closed]);
		await sandbox.query(`insert into booking_reservations(
			request_id, technician_id, slot_date, slot_hour, coins, created_at, expires_at, confirmed_at, released_at
		) values ($1, $2, '2026-12-10', $3, $4, $5, $5::timestamptz + interval '15 minutes', $6, $7)`,
		[id, technician, slotHour, coins, created, unconfirmed ? null : captured, status === "confirmed" ? null : captured]);
		await sandbox.query(`insert into booking_payments(
			request_id, provider_order_id, provider_payment_id, amount_paise, status, captured_at
		) values ($1, $2, $3, $4, $5, $6)`, [id, `order_${id}`, `pay_${id}`, amount, unconfirmed ? "refund_pending" : "paid", captured]);
		return id;
	}

	const completed = await book({
		name: "Boundary assignment", created: "2026-12-07T18:30:00Z", captured: "2026-12-07T18:34:00Z", closed: "2026-12-08T18:30:00Z",
	});
	const visit = await book({
		name: "Earlier assignment, later visit", status: "visit_only", created: "2026-12-07T18:28:00Z",
		captured: "2026-12-07T18:29:59Z", closed: "2026-12-08T18:32:00Z",
	});
	const upcoming = await book({
		name: "Earlier assignment, later capture", status: "confirmed", created: "2026-12-07T18:29:59Z",
		captured: "2026-12-07T18:31:00Z", charge: 23000,
	});
	const cancelled = await book({
		name: "Cancelled valid booking", status: "cancelled", created: "2026-12-08T18:28:00Z",
		captured: "2026-12-08T18:31:00Z", closed: "2026-12-09T17:59:00Z", charge: 4200,
	});
	await book({
		name: "Exclusive end", created: "2026-12-09T18:30:00Z", captured: "2026-12-09T18:31:00Z", closed: "2026-12-09T18:32:00Z",
	});
	await book({
		name: "Past slot today", status: "confirmed", slotHour: 10,
		created: "2026-12-07T16:00:00Z", captured: "2026-12-07T16:02:00Z",
	});
	await book({
		name: "Late capture", status: "accepted", unconfirmed: true,
		created: "2026-12-08T02:00:00Z", captured: "2026-12-08T02:25:00Z", charge: 50000,
	});
	await book({
		name: "Invalid captured amount", created: "2026-12-08T02:00:00Z", captured: "2026-12-08T02:03:00Z",
		closed: "2026-12-08T02:30:00Z", charge: 52000, amount: 51999,
	});
	const otherCompleted = await book({
		name: "Other technician's service", technician: other, subservice: otherService,
		created: "2026-12-08T02:00:00Z", captured: "2026-12-08T02:02:00Z", closed: "2026-12-09T02:30:00Z", charge: 57000, coins: 4,
	});
	await book({
		name: "Other technician's upcoming", technician: other, subservice: otherService, status: "confirmed",
		created: "2026-12-08T02:00:00Z", captured: "2026-12-08T02:02:00Z", charge: 60000, coins: 5,
	});
	await sandbox.query(`insert into booking_reviews(request_id, rating, created_at)
		values ($1, 4, '2026-12-09T17:00:00Z'), ($2, 5, '2026-12-09T13:00:00Z')`, [completed, otherCompleted]);

	const range = { preset: "custom", from: "2026-12-08", to: "2026-12-09" } as const;
	const now = new Date("2026-12-10T05:00:00Z");
	const metrics = await readTechnicianAnalytics(database, owner, range, now);
	assert.equal(metrics.assigned, 2);
	assert.equal(metrics.completed, 1);
	assert.equal(metrics.visitOnly, 1);
	assert.equal(metrics.serviceChargesPaise, 39200);
	assert.equal(metrics.rating, 4);
	assert.equal(metrics.reviews, 1);
	assert.equal(metrics.coinsUsed, "3.75");
	assert.equal(metrics.coinBalance, "7.50");
	assert.equal(metrics.upcoming, 1);
	assert.deepEqual(metrics.daily, [
		{ day: "2026-12-08", assigned: 2, completed: 0, visitOnly: 0, serviceChargesPaise: 35000 },
		{ day: "2026-12-09", assigned: 0, completed: 1, visitOnly: 1, serviceChargesPaise: 4200 },
	]);
	assert.deepEqual(metrics.today, { assigned: 1, completed: 1, visitOnly: 0, serviceChargesPaise: 12000, active: 2 });
	assert.deepEqual(metrics.chargesByCategory, [{ category: "Electrical", paise: 39200 }]);
	assert.deepEqual(metrics.outcomes, { active: 0, completed: 1, visitOnly: 0, cancelled: 1 });
	assert.deepEqual(metrics.subservices, [{ id: ownService, name: "Fan Repair", category: "Electrical", total: 2 }]);
	assert.deepEqual(metrics.activity.map(({ id, event }) => [id, event]), [
		[cancelled, "closed"], [visit, "closed"], [cancelled, "captured"], [completed, "closed"],
		[cancelled, "assigned"], [completed, "captured"], [upcoming, "captured"], [completed, "assigned"],
	]);
	assert.equal(metrics.activity.at(-1)?.at.toISOString(), "2026-12-07T18:30:00.000Z");

	const otherMetrics = await readTechnicianAnalytics(database, other, range, now);
	assert.equal(otherMetrics.serviceChargesPaise, 117000);
	assert.equal(otherMetrics.rating, 5);
	assert.equal(otherMetrics.coinBalance, "40.00");
	assert.equal(otherMetrics.activity.length, 5);
	assert.ok(otherMetrics.activity.every(({ service }) => service.startsWith("Other technician's")));

	const empty = await readTechnicianAnalytics(database, owner, { ...range, from: "2026-12-01", to: "2026-12-01" }, now);
	assert.equal(empty.rating, null);
	assert.equal(empty.upcoming, 1);
	assert.equal(empty.coinBalance, "7.50");
	assert.deepEqual(empty.today, metrics.today);
	assert.deepEqual(empty.chargesByCategory, []);
	assert.deepEqual(empty.activity, []);
});

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { bookingAvailableHours, bookingCoverage, customerBookingOptions, listCustomerBookingRequests, sendCustomerBookingRequest } from "./customer-requests.server.ts";
import { bookingRetryMs, bookingSearchMs, sendBookingRequestSchema } from "./customer-requests-model.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("coverage, private offers, deadlines and server-side book-again cooldown", { skip: pglite ? undefined : "PGlite not configured" }, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const directory = new URL("../../../../drizzle/", import.meta.url);
	const files = (await readdir(directory)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
	for (const file of files) await sandbox.exec(await readFile(new URL(file, directory), "utf8"));
	const client = new pg.Client();
	Object.assign(client, {
		query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
			sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value, 1082: (value: string) => value } }),
	});
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	const ids = Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
	const [customer, otherCustomer, techUser, wrongPinUser, otherServiceUser, tech, wrongPin, otherService, electrical, plumbing, fan, switchboard, home, outside, otherHome] = ids;
	await sandbox.query(`insert into users(id,account_type,name,mobile,email,is_mobile_verified,is_email_verified) values
		($1,'customer','Customer','+919999900001','customer@example.invalid',true,true),
		($2,'customer','Other','+919999900002','other@example.invalid',true,true),
		($3,'technician','Technician','+919999900003','tech@example.invalid',true,true),
		($4,'technician','Wrong PIN','+919999900004','wrong-pin@example.invalid',true,true),
		($5,'technician','Other service','+919999900005','other-service@example.invalid',true,true)`,
	[customer, otherCustomer, techUser, wrongPinUser, otherServiceUser]);
	await sandbox.query(`insert into addresses(user_id,id,label,address_line,city,state,pincode,is_default) values
		($1,$2,'Home','House 1','Surat','Gujarat','395001',true),
		($1,$3,'Outside','House 2','Surat','Gujarat','395002',false),
		($4,$5,'Other home','House 3','Surat','Gujarat','395001',true)`,
	[customer, home, outside, otherCustomer, otherHome]);
	await sandbox.query(`insert into addresses(user_id,label,address_line,city,state,pincode,is_default) values
		($1,'Default','Office','Surat','Gujarat','395001',true),
		($2,'Default','Office','Surat','Gujarat','395003',true),
		($3,'Default','Office','Surat','Gujarat','395001',true)`,
	[techUser, wrongPinUser, otherServiceUser]);
	await sandbox.query(`insert into technician_profiles(id,user_id,verification_status,active_status) values
		($1,$2,'approved','active'), ($3,$4,'approved','active'), ($5,$6,'approved','active')`,
	[tech, techUser, wrongPin, wrongPinUser, otherService, otherServiceUser]);
	await sandbox.query("insert into service_categories(id,name) values ($1,'Electrical'),($2,'Plumbing')", [electrical, plumbing]);
	await sandbox.query(`insert into sub_service_categories(id,category_id,name,description,service_charge_paise,coins_required) values
		($1,$3,'Fan Repair','Diagnosis',12500,2.5),($2,$3,'Switchboard Repair','Wiring',15000,1)`, [fan, switchboard, electrical]);
	await sandbox.query("insert into technician_service_categories(technician_id,category_id) values ($1,$4),($2,$4),($3,$4)", [tech, wrongPin, otherService, electrical]);
	await sandbox.query(`insert into technician_subcategory_services(technician_id,subcategory_id,is_enabled) values
		($1,$4,true),($2,$4,true),($3,$5,true)`, [tech, wrongPin, otherService, fan, switchboard]);
	await sandbox.query(`insert into technician_availability_slots(technician_id,availability_date,start_hour) values
		($1,'2026-12-08',10),($1,'2026-12-08',12),($2,'2026-12-08',13),($3,'2026-12-08',14)`, [tech, wrongPin, otherService]);

	const now = new Date("2026-12-08T05:00:00Z"); // 10:30 IST
	const input = sendBookingRequestSchema.parse({ addressId: home, categoryId: electrical, subcategoryId: fan, date: "2026-12-08", hour: 12, expectedChargePaise: 12500 });
	const send = (changes = {}, time = now.getTime()) => sendCustomerBookingRequest(db, customer, { ...input, ...changes }, () => new Date(time));
	assert.equal((await customerBookingOptions(db, customer)).ready, true);
	assert.deepEqual((await bookingCoverage(db, customer, input)).map((entry) => entry.id), [fan, switchboard]);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, categoryId: plumbing }), []);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, addressId: outside }), []);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, addressId: otherHome }), []);
	assert.deepEqual(await bookingAvailableHours(db, customer, input, now), [12]);
	assert.deepEqual(await send({ addressId: otherHome }), { ok: false, reason: "address" });
	assert.deepEqual(await send({ hour: 13 }), { ok: false, reason: "unavailable" });
	assert.deepEqual(await send({ expectedChargePaise: 9999 }), { ok: false, reason: "price" });
	const sent = await send();
	assert.ok(sent.ok && !sent.reused);
	assert.deepEqual((await sandbox.query("select request_id,technician_id from technician_booking_offers")).rows, [{ request_id: sent.id, technician_id: tech }]);
	assert.deepEqual(await send(), { ok: true, id: sent.id, reused: true });
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, now)).rows.length, 0);
	assert.equal((await listCustomerBookingRequests(db, customer, now)).rows[0].status, "searching");
	const expiry = now.getTime() + bookingSearchMs;
	const [expired] = (await listCustomerBookingRequests(db, customer, new Date(expiry))).rows;
	assert.equal(expired.status, "expired");
	assert.equal(expired.retryAt, expiry + bookingRetryMs);
	assert.deepEqual(await send({}, expiry + bookingRetryMs - 1), { ok: false, reason: "cooldown" });
	const retried = await send({}, expiry + bookingRetryMs);
	assert.ok(retried.ok && !retried.reused && retried.id !== sent.id);
	await sandbox.query("update technician_service_categories set is_enabled=false, disabled_reason='Test' where technician_id=$1", [tech]);
	assert.deepEqual(await bookingAvailableHours(db, customer, input, now), []);
});

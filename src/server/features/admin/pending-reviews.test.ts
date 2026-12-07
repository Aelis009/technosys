import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PgDialect } from "drizzle-orm/pg-core";
import { readPendingReviewCounts } from "./pending-reviews.server.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("groups pending admin work and excludes completed and archived requests", {
	skip:
		!pglite &&
		"Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to a disposable PGlite module",
}, async (t) => {
	assert.ok(pglite);
	const { PGlite } = await import(pathToFileURL(pglite).href);
	const db = new PGlite();
	t.after(() => db.close());
	await db.exec(`
		create table technician_profiles (id int, archived_at timestamp, verification_status text);
		create table technician_service_requests (technician_id int, status text);
		create table technician_profile_change_requests (technician_id int, kind text, status text);
		insert into technician_profiles values (1, null, 'pending'), (2, null, 'approved'), (3, now(), 'pending');
		insert into technician_service_requests values (2, 'pending'), (2, 'approved'), (3, 'pending');
		insert into technician_profile_change_requests values
			(2, 'identity', 'pending'), (2, 'bank', 'pending'), (2, 'bank', 'approved'), (3, 'identity', 'pending');
	`);
	const dialect = new PgDialect();
	const database = {
		execute(query: Parameters<typeof dialect.sqlToQuery>[0]) {
			const { sql, params } = dialect.sqlToQuery(query);
			return db.query(sql, params);
		},
	};
	assert.deepEqual(await readPendingReviewCounts(database), {
		applications: 1,
		services: 1,
		identity: 1,
		bank: 1,
	});
	await db.exec(
		"update technician_service_requests set status = 'approved' where technician_id = 2",
	);
	assert.equal((await readPendingReviewCounts(database)).services, 0);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PgDialect } from "drizzle-orm/pg-core";
import { resolveAnalyticsRange } from "../../../lib/analytics-range.ts";
import { readAdminDashboardAnalytics } from "./dashboard-analytics.server.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;

test("uses local event dates, keeps late captures and refunds separate, and ranks eligible reviews", {
	skip: !pglite && "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to a disposable PGlite module",
}, async (t) => {
	assert.ok(pglite);
	const { PGlite } = await import(pathToFileURL(pglite).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec(`
		create table users (id text, name text, is_active boolean, account_type text, created_at timestamptz);
		create table technician_profiles (id text, user_id text, verification_status text, active_status text, archived_at timestamptz);
		create table technician_service_requests (technician_id text, status text);
		create table technician_profile_change_requests (technician_id text, kind text, status text);
		create table service_categories (id text, name text);
		create table sub_service_categories (id text, category_id text);
		create table customer_booking_requests (id text, subcategory_id text, status text, created_at timestamptz, closed_at timestamptz, service_charge_paise int);
		create table booking_reservations (request_id text, technician_id text, confirmed_at timestamptz);
		create table booking_payments (request_id text, status text, provider_payment_id text, amount_paise int, captured_at timestamptz, refunded_at timestamptz, created_at timestamptz);
		create table booking_reviews (request_id text, rating int, created_at timestamptz);
		create table booking_complaints (request_id text);
		create table subscription_purchases (provider_payment_id text, price_paise int, paid_at timestamptz);

		insert into users values
			('u1', 'Anita', true, 'technician', '2026-01-01'),
			('u2', 'Bo', false, 'technician', '2026-01-01'),
			('u3', 'Chin', true, 'technician', '2026-01-01'),
			('u4', 'Dev', true, 'technician', '2026-01-01'),
			('c1', 'Customer', true, 'customer', '2026-12-07T18:30:00Z'),
			('c2', 'Earlier customer', true, 'customer', '2026-12-07T18:29:59Z');
		insert into technician_profiles values
			('tech1', 'u1', 'approved', 'active', null),
			('tech2', 'u2', 'approved', 'active', null),
			('tech3', 'u3', 'approved', 'active', '2026-11-01'),
			('tech4', 'u4', 'pending', 'inactive', null);
		insert into technician_service_requests values ('tech1', 'pending'), ('tech3', 'pending');
		insert into technician_profile_change_requests values ('tech1', 'bank', 'pending');
		insert into service_categories values ('electrical', 'Electrical'), ('plumbing', 'Plumbing');
		insert into sub_service_categories values ('light', 'electrical'), ('tap', 'plumbing');
		insert into customer_booking_requests values
			('a', 'light', 'completed', '2026-12-07T18:29:59Z', '2026-12-07T18:30:00Z', 100),
			('b', 'tap', 'completed', '2026-12-07T18:30:00Z', '2026-12-08T18:30:00Z', 100),
			('c', 'light', 'visit_only', '2026-12-08T02:00:00Z', '2026-12-08T18:31:00Z', 100),
			('d', 'light', 'completed', '2026-12-08T02:00:00Z', '2026-12-08T18:31:00Z', 100),
			('e', 'light', 'completed', '2026-12-08T02:00:00Z', '2026-12-08T18:32:00Z', 100),
			('f', 'tap', 'accepted', '2026-12-09T18:30:00Z', null, 400),
			('g', 'tap', 'expired', '2026-12-08T18:30:00Z', null, 500);
		insert into booking_reservations values
			('a', 'tech1', '2026-12-07T18:00:00Z'), ('b', 'tech1', '2026-12-08T01:00:00Z'),
			('c', 'tech1', '2026-12-08T04:00:00Z'), ('d', 'tech2', '2026-12-08T04:00:00Z'),
			('e', 'tech2', '2026-12-08T04:00:00Z'), ('g', 'tech2', null);
		alter table customer_booking_requests add column expires_at timestamptz;
		alter table booking_reservations add column expires_at timestamptz, add column released_at timestamptz;
		update customer_booking_requests set status = 'searching', expires_at = '2026-12-08T18:35:00Z' where id = 'g';
		insert into booking_payments values
			('a', 'paid', 'p_a', 100, '2026-12-07T18:00:00Z', null, '2026-12-07'),
			('b', 'paid', 'p_b', 100, '2026-12-08T01:00:00Z', null, '2026-12-08'),
			('c', 'paid', 'p_c', 100, '2026-12-08T04:00:00Z', null, '2026-12-08'),
			('d', 'paid', 'p_d', 100, '2026-12-08T04:00:00Z', null, '2026-12-08'),
			('e', 'paid', 'p_e', 100, '2026-12-08T04:00:00Z', null, '2026-12-08'),
			('f', 'review', null, 400, null, null, '2026-12-09'),
			('g', 'refunded', 'p_g', 500, '2026-12-07T18:30:00Z', '2026-12-08T18:30:00Z', '2026-12-07'),
			('older', 'refunded', 'p_old', 300, '2026-11-30', null, '2026-11-30'),
			('refund-review', 'refund_review', 'p_r', 700, '2026-12-08T18:30:00Z', null, '2026-12-08'),
			('pending', 'open', null, 900, null, null, '2026-12-08');
		insert into booking_reviews values
			('a', 4, '2026-12-08T19:00:00Z'), ('b', 5, '2026-12-08T19:00:00Z'),
			('c', 3, '2026-12-08T19:00:00Z'), ('d', 5, '2026-12-08T19:00:00Z'),
			('e', 5, '2026-12-08T19:00:00Z'), ('g', 5, '2026-12-08T19:00:00Z');
		insert into booking_complaints values ('a');
		insert into subscription_purchases values ('pkg_a', 1100, '2026-12-08T18:30:00Z'), (null, 1500, null);
	`);
	const dialect = new PgDialect();
	const database = {
		execute(query: Parameters<typeof dialect.sqlToQuery>[0]) {
			const { sql, params } = dialect.sqlToQuery(query);
			return sandbox.query(sql, params);
		},
	};
	const now = new Date("2026-12-09T15:00:00Z");
	const data = await readAdminDashboardAnalytics(database, resolveAnalyticsRange({
		preset: "custom", from: "2026-12-08", to: "2026-12-09",
	}, now), now);
	assert.deepEqual(data.daily, [
		{ day: "2026-12-08", requests: 4, completions: 1, bookingCharges: 900, coinPackageSales: 0, processedRefunds: 0 },
		{ day: "2026-12-09", requests: 1, completions: 3, bookingCharges: 700, coinPackageSales: 1100, processedRefunds: 500 },
	]);
	assert.equal(data.totalRequests, 5);
	assert.equal(data.completedServices, 4);
	assert.equal(data.verifiedCollections, 2700);
	assert.deepEqual(data.snapshot, {
		activeTechnicians: 1, newCustomers: 1, newCustomersToday: 0, submittedComplaints: 1, paymentReviews: 2,
		undatedRefundCount: 1, undatedRefundPaise: 300,
	});
	assert.deepEqual(data.paymentReviewRows.map(({ status }) => status), ["review", "refund_review"]);
	assert.deepEqual(data.pendingApprovals, { applications: 1, services: 1, identity: 0, bank: 1 });
	assert.deepEqual(data.today, { requests: 1, completed: 3, collections: 1800, customers: 0 });
	assert.deepEqual(data.chargesByCategory, [{ category: "Plumbing", paise: 600 }, { category: "Electrical", paise: 300 }]);
	assert.deepEqual(Object.fromEntries(data.statusMix.map(({ status, total }) => [status, total])), {
		completed: 3, visit_only: 1, expired: 1,
	});
	assert.deepEqual(data.topRated, [{ id: "tech1", name: "Anita", reviewCount: 3, rating: 4 }]);
	assert.deepEqual(data.technicianPerformance, [
		{ id: "tech1", name: "Anita", confirmed: 2, completed: 2, visitOnly: 1, reviewCount: 3, rating: 4 },
		{ id: "tech2", name: "Bo", confirmed: 2, completed: 2, visitOnly: 0, reviewCount: 2, rating: 5 },
	]);

	const empty = await readAdminDashboardAnalytics(database, resolveAnalyticsRange({
		preset: "custom", from: "2026-12-06", to: "2026-12-06",
	}, now), now);
	assert.deepEqual(empty.daily, [
		{ day: "2026-12-06", requests: 0, completions: 0, bookingCharges: 0, coinPackageSales: 0, processedRefunds: 0 },
	]);
	assert.deepEqual(empty.topRated, []);
	assert.deepEqual(empty.today, data.today);
	assert.equal(empty.snapshot.activeTechnicians, data.snapshot.activeTechnicians);
	assert.equal(empty.snapshot.paymentReviews, data.snapshot.paymentReviews);
	const afterPaymentWindow = new Date("2026-12-10T15:00:00Z");
	const tomorrow = await readAdminDashboardAnalytics(database, resolveAnalyticsRange({
		preset: "custom", from: "2026-12-10", to: "2026-12-10",
	}, afterPaymentWindow), afterPaymentWindow);
	assert.deepEqual(tomorrow.statusMix, [{ status: "payment_expired", total: 1 }]);
});

import { sql, type SQLWrapper } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingComplaints as complaints,
	bookingPayments as payments,
	bookingReservations as reservations,
	bookingReviews as reviews,
	customerBookingRequests as requests,
	serviceCategories as categories,
	subscriptionPurchases as purchases,
	subServiceCategories as subcategories,
	technicianProfiles as profiles,
	users,
} from "../../../db/schema.ts";
import { resolveAnalyticsRange } from "../../../lib/analytics-range.ts";
import { verifiedBooking } from "../bookings/paid-booking.server.ts";
import { readPendingReviewCounts } from "./pending-reviews.server.ts";

type Database = Pick<typeof db, "execute">;
type Range = ReturnType<typeof resolveAnalyticsRange>;
type DailyTotals = {
	requests: number;
	completions: number;
	bookingCharges: number;
	coinPackageSales: number;
	processedRefunds: number;
};
type DailyRow = { day: string; kind: keyof DailyTotals; total: number };
type Snapshot = {
	activeTechnicians: number;
	newCustomers: number;
	newCustomersToday: number;
	submittedComplaints: number;
	paymentReviews: number;
	undatedRefundCount: number;
	undatedRefundPaise: number;
};
type PaymentReview = {
	requestId: string;
	status: "review" | "refund_review";
};
type TechnicianActivity = {
	id: string;
	name: string;
	completed: number;
	visitOnly: number;
	confirmed: number;
	reviewCount: number;
	rating: number | null;
};
type BookingBreakdown = {
	status: typeof requests.$inferSelect.status | "payment_expired";
	total: number;
};

const ratingsMinimumReviews = 3;
const performanceLimit = 20;
const topRatedLimit = 8;

function inRange(column: SQLWrapper, { start, end }: Range) {
	return sql`${column} >= ${start.toISOString()}::timestamptz and ${column} < ${end.toISOString()}::timestamptz`;
}

function indiaDay(timestamp: SQLWrapper) {
	return sql`to_char(${timestamp} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`;
}

async function readDailyTotals(database: Database, range: Range, today: Range) {
	const requestDate = requests.createdAt;
	const completionDate = requests.closedAt;
	const captureDate = payments.capturedAt;
	const purchaseDate = purchases.paidAt;
	const refundDate = payments.refundedAt;
	const selectedOrToday = (column: SQLWrapper) => sql`(${inRange(column, range)} or ${inRange(column, today)})`;

	const { rows } = await database.execute<DailyRow>(sql`
		select ${indiaDay(requestDate)} as day, 'requests' as kind, count(*)::float8 as total
		from ${requests} where ${selectedOrToday(requestDate)} group by 1
		union all
		select ${indiaDay(completionDate)}, 'completions', count(*)::float8
		from ${requests}
		where ${requests.status} = 'completed' and ${selectedOrToday(completionDate)} group by 1
		union all
		select ${indiaDay(captureDate)}, 'bookingCharges', sum(${payments.amountPaise})::float8
		from ${payments}
		where ${payments.providerPaymentId} is not null and ${selectedOrToday(captureDate)} group by 1
		union all
		select ${indiaDay(purchaseDate)}, 'coinPackageSales', sum(${purchases.pricePaise})::float8
		from ${purchases}
		where ${purchases.providerPaymentId} is not null and ${selectedOrToday(purchaseDate)} group by 1
		union all
		select ${indiaDay(refundDate)}, 'processedRefunds', sum(${payments.amountPaise})::float8
		from ${payments}
		where ${payments.status} = 'refunded' and ${inRange(refundDate, range)} group by 1
	`);
	const byDay = new Map([...range.days, today.from].map((day) => [day, {
		requests: 0,
		completions: 0,
		bookingCharges: 0,
		coinPackageSales: 0,
		processedRefunds: 0,
	}]));
	for (const { day, kind, total } of rows) {
		const totals = byDay.get(day);
		if (totals) totals[kind] = total;
	}
	return { daily: range.days.map((day) => ({ day, ...byDay.get(day)! })), today: byDay.get(today.from)! };
}

async function readBookingBreakdowns(database: Database, range: Range, now: Date) {
	const { rows } = await database.execute<BookingBreakdown>(sql`
		select case
			when ${requests.status} = 'searching' and ${requests.expiresAt} <= ${now.toISOString()}::timestamptz then 'expired'
			when ${requests.status} = 'accepted' and (${reservations.expiresAt} is null
				or ${reservations.expiresAt} <= ${now.toISOString()}::timestamptz or ${reservations.releasedAt} is not null) then 'payment_expired'
			else ${requests.status}
		end as status, count(*)::int as total
		from ${requests}
		left join ${reservations} on ${reservations.requestId} = ${requests.id}
		where ${inRange(requests.createdAt, range)}
		group by 1
	`);
	return rows;
}

async function readCategoryCharges(database: Database, range: Range) {
	const { rows } = await database.execute<{ category: string; paise: number }>(sql`
		select ${categories.name} as category, sum(${payments.amountPaise})::float8 as paise
		from ${payments}
		join ${requests} on ${requests.id} = ${payments.requestId}
		join ${subcategories} on ${subcategories.id} = ${requests.subcategoryId}
		join ${categories} on ${categories.id} = ${subcategories.categoryId}
		where ${payments.providerPaymentId} is not null and ${inRange(payments.capturedAt, range)}
		group by 1 order by 2 desc, 1 limit 8
	`);
	return rows;
}

async function readSnapshot(database: Database, range: Range, today: Range) {
	const { rows: [snapshot] } = await database.execute<Snapshot>(sql`
		select
			(select count(*)::int from ${profiles}
			 join ${users} on ${users.id} = ${profiles.userId}
			 where ${profiles.archivedAt} is null and ${profiles.activeStatus} = 'active'
			 and ${profiles.verificationStatus} = 'approved' and ${users.isActive}) as "activeTechnicians",
			(select count(*)::int from ${users}
			 where ${users.accountType} = 'customer' and ${inRange(users.createdAt, range)}) as "newCustomers",
			(select count(*)::int from ${users}
			 where ${users.accountType} = 'customer' and ${inRange(users.createdAt, today)}) as "newCustomersToday",
			(select count(*)::int from ${complaints}) as "submittedComplaints",
			count(*) filter (where ${payments.status} in ('review', 'refund_review'))::int as "paymentReviews",
			count(*) filter (where ${payments.status} = 'refunded' and ${payments.refundedAt} is null)::int as "undatedRefundCount",
			coalesce(sum(${payments.amountPaise}) filter (
				where ${payments.status} = 'refunded' and ${payments.refundedAt} is null
			), 0)::float8 as "undatedRefundPaise"
		from ${payments}
	`);
	return snapshot;
}

async function readPaymentReviews(database: Database) {
	const { rows } = await database.execute<PaymentReview>(sql`
		select ${payments.requestId} as "requestId", ${payments.status} as status
		from ${payments} where ${payments.status} in ('review', 'refund_review')
		order by ${payments.createdAt} desc, ${payments.requestId} desc limit 10
	`);
	return rows;
}

async function readTechnicianPerformance(database: Database, range: Range) {
	const confirmed = inRange(reservations.confirmedAt, range);
	const closed = inRange(requests.closedAt, range);
	const finished = sql`${requests.status} in ('completed', 'visit_only')`;
	const eligibleReview = sql`${finished} and ${inRange(reviews.createdAt, range)}`;

	const { rows } = await database.execute<TechnicianActivity>(sql`
		select ${profiles.id} as id, coalesce(nullif(trim(${users.name}), ''), 'Unnamed technician') as name,
			count(*) filter (where ${closed} and ${requests.status} = 'completed')::int as completed,
			count(*) filter (where ${closed} and ${requests.status} = 'visit_only')::int as "visitOnly",
			count(*) filter (where ${confirmed})::int as confirmed,
			count(*) filter (where ${eligibleReview})::int as "reviewCount",
			avg(${reviews.rating}) filter (where ${eligibleReview})::float8 as rating
		from ${reservations}
		join ${requests} on ${requests.id} = ${reservations.requestId}
		join ${profiles} on ${profiles.id} = ${reservations.technicianId}
		join ${users} on ${users.id} = ${profiles.userId}
		join ${payments} on ${payments.requestId} = ${requests.id}
		left join ${reviews} on ${reviews.requestId} = ${requests.id}
		where ${payments.status} = 'paid' and ${verifiedBooking()}
			and (${confirmed} or (${closed} and ${finished}) or (${eligibleReview}))
		group by ${profiles.id}, ${users.name}
		order by completed desc, confirmed desc, "visitOnly" desc, "reviewCount" desc, name, id
	`);
	return {
		technicianPerformance: rows.slice(0, performanceLimit),
		performanceTotal: rows.length,
		ratingsMinimumReviews,
		topRated: rows.flatMap(({ id, name, rating, reviewCount }) =>
			rating !== null && reviewCount >= ratingsMinimumReviews ? [{ id, name, rating, reviewCount }] : [],
		).sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
			.slice(0, topRatedLimit),
	};
}

export async function readAdminDashboardAnalytics(database: Database, range: Range, now: Date) {
	const todayDate = resolveAnalyticsRange({}, now).to;
	const todayRange = resolveAnalyticsRange({ preset: "custom", from: todayDate, to: todayDate }, now);
	const { daily, today } = await readDailyTotals(database, range, todayRange);
	const statusMix = await readBookingBreakdowns(database, range, now);
	const chargesByCategory = await readCategoryCharges(database, range);
	const snapshot = await readSnapshot(database, range, todayRange);
	const pendingApprovals = await readPendingReviewCounts(database);
	const paymentReviewRows = await readPaymentReviews(database);
	const performance = await readTechnicianPerformance(database, range);
	return {
		from: range.from,
		to: range.to,
		asOf: now.toISOString(),
		daily,
		today: {
			requests: today.requests,
			completed: today.completions,
			collections: today.bookingCharges + today.coinPackageSales,
			customers: snapshot.newCustomersToday,
		},
		totalRequests: daily.reduce((total, day) => total + day.requests, 0),
		completedServices: daily.reduce((total, day) => total + day.completions, 0),
		verifiedCollections: daily.reduce((total, day) => total + day.bookingCharges + day.coinPackageSales, 0),
		snapshot,
		pendingApprovals,
		paymentReviewRows,
		statusMix,
		chargesByCategory,
		...performance,
	};
}

export type AdminDashboardAnalytics = Awaited<ReturnType<typeof readAdminDashboardAnalytics>>;

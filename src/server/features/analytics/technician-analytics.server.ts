import { and, asc, count, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { unionAll, type PgColumn } from "drizzle-orm/pg-core";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments,
	bookingReservations as reservations,
	bookingReviews as reviews,
	customerBookingRequests as requests,
	serviceCategories as categories,
	subServiceCategories as services,
	technicianWallets as wallets,
} from "../../../db/schema.ts";
import { resolveAnalyticsRange, type AnalyticsRange } from "#/lib/analytics-range";
import { verifiedBooking } from "../bookings/paid-booking.server.ts";

export async function readTechnicianAnalytics(
	database: Pick<typeof db, "select">, technicianId: string, input: AnalyticsRange, now = new Date(),
) {
	const { from, to, start, end, days } = resolveAnalyticsRange(input, now);
	const today = resolveAnalyticsRange({}, now).to;
	const todayRange = resolveAnalyticsRange({ preset: "custom", from: today, to: today }, now);
	const ownBooking = and(eq(reservations.technicianId, technicianId), verifiedBooking());
	const paid = eq(payments.status, "paid");
	const closedStatus = inArray(requests.status, ["completed", "visit_only", "cancelled"]);
	const inRange = (column: PgColumn) => and(gte(column, start), lt(column, end));
	const inRangeOrToday = (column: PgColumn) => or(inRange(column), and(gte(column, todayRange.start), lt(column, todayRange.end)));
	const assignedInRange = inRange(reservations.createdAt);
	const closedInRange = inRange(requests.closedAt);
	const capturedInRange = and(paid, inRange(payments.capturedAt));

	const assignmentDay = indiaDay(reservations.createdAt);
	const closeDay = indiaDay(requests.closedAt);
	const captureDay = indiaDay(payments.capturedAt);
	const completionByStatus = (status: "completed" | "visit_only") =>
		sql<number>`count(*) filter (where ${requests.status} = ${status})`.mapWith(Number);
	const activityFields = (
		column: PgColumn, event: "assigned" | "captured" | "closed",
	) => ({
		id: requests.id, service: requests.serviceName, status: requests.status,
		at: sql`${column}`.mapWith(reservations.createdAt).as("at"),
		event: sql<typeof event>`${event}::text`.as("event"),
	});
	const recent = unionAll(
		database.select(activityFields(reservations.createdAt, "assigned"))
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, assignedInRange)),
		database.select(activityFields(payments.capturedAt, "captured"))
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, capturedInRange)),
		database.select(activityFields(requests.closedAt, "closed"))
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, closedStatus, closedInRange)),
	).as("recent_booking_events");

	const assignments = await database.select({ day: assignmentDay, total: count() })
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, inRangeOrToday(reservations.createdAt))).groupBy(assignmentDay);
	const closes = await database.select({
			day: closeDay,
			completed: completionByStatus("completed"),
			visitOnly: completionByStatus("visit_only"),
		}).from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, inArray(requests.status, ["completed", "visit_only"]), inRangeOrToday(requests.closedAt))).groupBy(closeDay);
	const captures = await database.select({ day: captureDay, paise: sql<number>`sum(${payments.amountPaise})`.mapWith(Number) })
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, paid, inRangeOrToday(payments.capturedAt))).groupBy(captureDay);
	const chargesByCategory = await database.select({
		category: requests.categoryName, paise: sql<number>`sum(${payments.amountPaise})`.mapWith(Number),
	}).from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
		.innerJoin(payments, eq(payments.requestId, reservations.requestId))
		.where(and(ownBooking, capturedInRange)).groupBy(requests.categoryName)
		.orderBy(desc(sql`sum(${payments.amountPaise})`), asc(requests.categoryName)).limit(8);
	const outcomes = await database.select({ status: requests.status, total: count() })
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, assignedInRange)).groupBy(requests.status);
	const subservices = await database.select({
			id: services.id, name: services.name, category: categories.name, total: count(),
		}).from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.innerJoin(services, eq(services.id, requests.subcategoryId))
			.innerJoin(categories, eq(categories.id, services.categoryId))
			.where(and(ownBooking, assignedInRange)).groupBy(services.id, services.name, categories.name)
			.orderBy(desc(count()), asc(services.name), asc(services.id)).limit(8);
	const [rating] = await database.select({ average: sql<number | null>`avg(${reviews.rating})`.mapWith(Number), total: count() })
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.innerJoin(reviews, eq(reviews.requestId, reservations.requestId))
			.where(and(ownBooking, inRange(reviews.createdAt)));
	const [coins] = await database.select({ used: sql<string>`coalesce(sum(${reservations.coins}), 0)::text` })
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, inRange(reservations.confirmedAt)));
	const [wallet] = await database.select({ balance: wallets.balance }).from(wallets).where(eq(wallets.technicianId, technicianId));
	const [snapshot] = await database.select({
		active: count(),
		upcoming: sql<number>`count(*) filter (where (${reservations.slotDate} + make_time(${reservations.slotHour}, 0, 0))
			at time zone 'Asia/Kolkata' >= ${now.toISOString()}::timestamptz)`.mapWith(Number),
	})
			.from(reservations).innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, reservations.requestId))
			.where(and(ownBooking, paid, eq(requests.status, "confirmed"), isNull(reservations.releasedAt)));
	const activity = await database.select().from(recent).orderBy(desc(recent.at), asc(recent.id), desc(recent.event)).limit(10);

	const assignmentsByDay = new Map(assignments.map(({ day, total }) => [day, total]));
	const closesByDay = new Map(closes.map((row) => [row.day, row]));
	const capturesByDay = new Map(captures.map(({ day, paise }) => [day, paise]));
	const outcomesByStatus = new Map(outcomes.map(({ status, total }) => [status, total]));
	const daily = days.map((day) => ({
		day, assigned: assignmentsByDay.get(day) ?? 0,
		completed: closesByDay.get(day)?.completed ?? 0,
		visitOnly: closesByDay.get(day)?.visitOnly ?? 0,
		serviceChargesPaise: capturesByDay.get(day) ?? 0,
	}));

	return {
		technicianId, from, to,
		asOf: now,
		assigned: daily.reduce((total, row) => total + row.assigned, 0),
		completed: daily.reduce((total, row) => total + row.completed, 0),
		visitOnly: daily.reduce((total, row) => total + row.visitOnly, 0),
		serviceChargesPaise: daily.reduce((total, row) => total + row.serviceChargesPaise, 0),
		daily,
		today: {
			assigned: assignmentsByDay.get(today) ?? 0,
			completed: closesByDay.get(today)?.completed ?? 0,
			visitOnly: closesByDay.get(today)?.visitOnly ?? 0,
			serviceChargesPaise: capturesByDay.get(today) ?? 0,
			active: snapshot?.active ?? 0,
		},
		outcomes: {
			active: outcomesByStatus.get("confirmed") ?? 0,
			completed: outcomesByStatus.get("completed") ?? 0,
			visitOnly: outcomesByStatus.get("visit_only") ?? 0,
			cancelled: outcomesByStatus.get("cancelled") ?? 0,
		},
		subservices,
		chargesByCategory,
		rating: rating?.average ?? null,
		reviews: rating?.total ?? 0,
		coinsUsed: coins?.used ?? "0",
		coinBalance: wallet?.balance ?? "0",
		upcoming: snapshot?.upcoming ?? 0,
		activity,
	};
}

function indiaDay(column: PgColumn) {
	return sql<string>`to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`;
}

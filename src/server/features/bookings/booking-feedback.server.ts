import { and, desc, eq, inArray, count } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations, bookingReviews as reviews,
	customerBookingRequests as requests, users,
} from "../../../db/schema.ts";
import type { bookingReviewInput } from "./booking-visit-model.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import { technicianFeedbackPageSize } from "./technician-bookings-model.ts";

type Database = Omit<typeof db, "$client">;
const finished = ["completed", "visit_only"] as const;

export async function saveBookingReview(database: Database, customerId: string, input: z.infer<typeof bookingReviewInput>) {
	return database.transaction(async (tx) => {
		const [booking] = await tx.select({ id: requests.id }).from(requests)
			.innerJoin(reservations, eq(reservations.requestId, requests.id))
			.innerJoin(payments, eq(payments.requestId, requests.id))
			.where(and(eq(requests.id, input.requestId), eq(requests.customerId, customerId), inArray(requests.status, finished),
				eq(payments.status, "paid"), verifiedBooking())).for("update", { of: requests });
		if (!booking) return "unavailable" as const;
		const [saved] = await tx.insert(reviews).values({
			requestId: input.requestId, rating: input.rating, comment: input.comment || null,
		}).onConflictDoNothing().returning({ id: reviews.requestId });
		return saved ? "saved" as const : "already-reviewed" as const;
	});
}

export function readServiceReviews(database: Pick<Database, "select">, subcategoryId: string) {
	return database.select({ rating: reviews.rating, comment: reviews.comment, createdAt: reviews.createdAt })
		.from(reviews)
		.innerJoin(requests, eq(requests.id, reviews.requestId))
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.where(and(eq(requests.subcategoryId, subcategoryId), inArray(requests.status, finished),
			eq(payments.status, "paid"), verifiedBooking()))
		.orderBy(desc(reviews.createdAt), desc(reviews.requestId)).limit(30);
}

export async function readTechnicianFeedback(database: Pick<Database, "select">, technicianId: string, requestedPage: number) {
	const eligible = and(eq(reservations.technicianId, technicianId), inArray(requests.status, finished),
		eq(payments.status, "paid"), verifiedBooking());
	const distribution = await database.select({ rating: reviews.rating, total: count() })
		.from(reviews)
		.innerJoin(requests, eq(requests.id, reviews.requestId))
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.where(eligible)
		.groupBy(reviews.rating);
	const total = distribution.reduce((sum, row) => sum + row.total, 0);
	const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / technicianFeedbackPageSize)));
	const rows = total ? await database.select({
		id: reviews.requestId, rating: reviews.rating, comment: reviews.comment, reviewedAt: reviews.createdAt,
		customerName: users.name, bookingDate: reservations.slotDate, service: requests.serviceName,
	}).from(reviews)
		.innerJoin(requests, eq(requests.id, reviews.requestId))
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.innerJoin(users, eq(users.id, requests.customerId))
		.where(eligible).orderBy(desc(reviews.createdAt), desc(reviews.requestId))
		.limit(technicianFeedbackPageSize).offset((page - 1) * technicianFeedbackPageSize) : [];
	return { page, total, distribution, rows };
}

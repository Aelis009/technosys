import { and, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations, bookingReviews as reviews,
	customerBookingRequests as requests,
} from "../../../db/schema.ts";
import type { bookingReviewInput } from "./booking-visit-model.ts";
import { verifiedBooking } from "./paid-booking.server.ts";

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

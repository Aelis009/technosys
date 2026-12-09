import { and, desc, eq, inArray, count, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	bookingComplaints as complaints, bookingPayments as payments, bookingReservations as reservations, bookingReviews as reviews,
	customerBookingRequests as requests, technicianProfiles, users,
} from "../../../db/schema.ts";
import type { bookingComplaintInput, bookingReviewInput } from "./booking-visit-model.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import { technicianFeedbackPageSize } from "./technician-bookings-model.ts";

type Database = Omit<typeof db, "$client">;
const finished = ["completed", "visit_only"] as const;

function lockFinishedBooking(database: Pick<Database, "select">, customerId: string, requestId: string) {
	return database.select({ id: requests.id }).from(requests)
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.where(and(eq(requests.id, requestId), eq(requests.customerId, customerId), inArray(requests.status, finished),
			eq(payments.status, "paid"), verifiedBooking())).for("update", { of: requests });
}

export async function saveBookingReview(database: Database, customerId: string, input: z.infer<typeof bookingReviewInput>) {
	return database.transaction(async (tx) => {
		const [booking] = await lockFinishedBooking(tx, customerId, input.requestId);
		if (!booking) return "unavailable" as const;
		const [saved] = await tx.insert(reviews).values({
			requestId: input.requestId, rating: input.rating, comment: input.comment || null,
		}).onConflictDoNothing().returning({ id: reviews.requestId });
		return saved ? "saved" as const : "already-reviewed" as const;
	});
}

export async function saveBookingComplaint(database: Database, customerId: string, input: z.infer<typeof bookingComplaintInput>) {
	return database.transaction(async (tx) => {
		const [booking] = await lockFinishedBooking(tx, customerId, input.requestId);
		if (!booking) return "unavailable" as const;
		const [saved] = await tx.insert(complaints).values(input)
			.onConflictDoNothing().returning({ id: complaints.requestId });
		return saved ? "saved" as const : "already-submitted" as const;
	});
}

const technicianUser = alias(users, "feedback_technician");

export async function readAdminBookingFeedback(database: Pick<Database, "select">, tab: "reviews" | "complaints", requestedPage: number) {
	const isComplaint = tab === "complaints";
	const entries = isComplaint ? complaints : reviews;
	const [[{ total }], rows] = await Promise.all([
		database.select({ total: count() }).from(entries),
		database.select({
			id: entries.requestId, createdAt: entries.createdAt,
			message: isComplaint ? complaints.message : reviews.comment,
			rating: isComplaint ? sql<null>`null` : reviews.rating,
			service: requests.serviceName, date: requests.slotDate,
			customer: users.name, technician: technicianUser.name,
		}).from(entries)
			.innerJoin(requests, eq(requests.id, entries.requestId))
			.innerJoin(users, eq(users.id, requests.customerId))
			.leftJoin(reservations, eq(reservations.requestId, requests.id))
			.leftJoin(technicianProfiles, eq(technicianProfiles.id, reservations.technicianId))
			.leftJoin(technicianUser, eq(technicianUser.id, technicianProfiles.userId))
			.orderBy(desc(entries.createdAt), desc(entries.requestId))
			.limit(technicianFeedbackPageSize).offset((requestedPage - 1) * technicianFeedbackPageSize),
	]);
	return { rows, total };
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

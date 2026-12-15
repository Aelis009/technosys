import { and, eq } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments,
	bookingReservations as reservations,
	bookingVerificationCodes as codes,
	customerBookingRequests as requests,
} from "../../../db/schema.ts";
import { verifiedBooking } from "./paid-booking.server.ts";

export function cancelPaidBooking(
	database: Pick<typeof db, "transaction">,
	customerId: string,
	requestId: string,
) {
	return database.transaction(async (tx) => {
		const [booking] = await tx.select({
			status: requests.status,
			arrivedAt: requests.arrivedAt,
			releasedAt: reservations.releasedAt,
		}).from(requests)
			.innerJoin(reservations, eq(reservations.requestId, requests.id))
			.innerJoin(payments, eq(payments.requestId, requests.id))
			.where(and(
				eq(requests.id, requestId),
				eq(requests.customerId, customerId),
				eq(payments.status, "paid"),
				verifiedBooking(),
			))
			.for("update", { of: [requests, reservations] });

		if (booking?.status === "cancelled") return "cancelled" as const;
		if (booking?.status !== "confirmed" || booking.arrivedAt || booking.releasedAt) {
			return "unavailable" as const;
		}

		const now = new Date();
		await tx.update(reservations).set({ releasedAt: now }).where(eq(reservations.requestId, requestId));
		await tx.delete(codes).where(eq(codes.requestId, requestId));
		await tx.update(requests).set({ status: "cancelled", closedAt: now }).where(eq(requests.id, requestId));
		return "cancelled" as const;
	});
}

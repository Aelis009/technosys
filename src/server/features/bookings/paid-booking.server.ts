import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { bookingPayments, bookingReservations, customerBookingRequests } from "../../../db/schema.ts";

export function verifiedBooking() {
	return and(
		inArray(customerBookingRequests.status, ["confirmed", "completed", "visit_only", "cancelled"]),
		isNotNull(bookingReservations.confirmedAt),
		isNotNull(bookingPayments.capturedAt),
		eq(bookingPayments.amountPaise, customerBookingRequests.serviceChargePaise),
	);
}

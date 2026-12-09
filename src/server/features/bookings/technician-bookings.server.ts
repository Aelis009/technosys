import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations,
	customerBookingRequests as requests, subServiceCategories as services, users,
} from "../../../db/schema.ts";
import { unreadBookingChat } from "./booking-chat.server.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import type { technicianBookingView } from "./technician-bookings-model.ts";

export function readTechnicianBookings(database: Pick<typeof db, "select">, technicianId: string, view: ReturnType<typeof technicianBookingView.parse>) {
	const slotOrder = view === "active" ? asc : desc;
	const statuses = view === "completed" ? ["completed", "visit_only"] as const
		: view === "cancelled" ? ["cancelled"] as const : ["confirmed"] as const;
	return database.select({
		id: requests.id, service: requests.serviceName, category: requests.categoryName,
		status: requests.status, charge: requests.serviceChargePaise, paymentStatus: payments.status,
		arrivedAt: requests.arrivedAt,
		imageUrl: services.imageUrl, coins: reservations.coins,
		date: reservations.slotDate, hour: reservations.slotHour,
		name: users.name, phone: users.mobile, address: requests.addressSnapshot,
		unreadMessages: unreadBookingChat("technician"),
	}).from(reservations)
		.innerJoin(requests, eq(requests.id, reservations.requestId))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.innerJoin(users, eq(users.id, requests.customerId))
		.innerJoin(services, eq(services.id, requests.subcategoryId))
		.where(and(eq(reservations.technicianId, technicianId), verifiedBooking(), inArray(requests.status, statuses)))
		.orderBy(slotOrder(reservations.slotDate), slotOrder(reservations.slotHour), asc(requests.id)).limit(100);
}

import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations,
	customerBookingRequests as requests, subServiceCategories as services, users,
} from "../../../db/schema.ts";
import { unreadBookingChat } from "./booking-chat.server.ts";
import { bookingListPage, bookingPageSize } from "./booking-pagination.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import type { technicianBookingView } from "./technician-bookings-model.ts";

export function readTechnicianBookings(database: Pick<typeof db, "transaction">, technicianId: string, view: ReturnType<typeof technicianBookingView.parse>, requestedPage = 1) {
	const slotOrder = view === "active" ? asc : desc;
	const statuses = view === "completed" ? ["completed", "visit_only"] as const
		: view === "cancelled" ? ["cancelled"] as const : ["confirmed"] as const;
	const eligible = and(eq(reservations.technicianId, technicianId), verifiedBooking(), inArray(requests.status, statuses));
	return database.transaction(async (tx) => {
		const [{ total }] = await tx.select({ total: count() }).from(reservations)
			.innerJoin(requests, eq(requests.id, reservations.requestId))
			.innerJoin(payments, eq(payments.requestId, requests.id))
			.where(eligible);
		const { page, offset } = bookingListPage(total, requestedPage);
		const rows = total ? await tx.select({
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
			.where(eligible)
			.orderBy(slotOrder(reservations.slotDate), slotOrder(reservations.slotHour), asc(requests.id))
			.limit(bookingPageSize).offset(offset) : [];
		return { rows, page, total };
	}, { isolationLevel: "repeatable read", accessMode: "read only" });
}

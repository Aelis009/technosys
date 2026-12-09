import { and, eq, isNull, lte } from "drizzle-orm";
import type { z } from "zod";
import { canAddAvailabilityHour, getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations, bookingReschedules as reschedules,
	bookingVerificationCodes as codes, customerBookingRequests as requests, subServiceCategories as services,
	technicianAvailabilitySlots as slots, technicianProfiles as technicians,
} from "../../../db/schema.ts";
import type { saveRescheduleInput } from "./booking-visit-model.ts";
import { availableTechnicians } from "./customer-requests.server.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import { unreservedSlot } from "./reservations.server.ts";

type Database = Omit<typeof db, "$client">;
type Reader = Pick<Database, "select" | "selectDistinct">;

function reschedulableBooking(database: Reader, customerId: string, requestId: string) {
	return database.select({
		technicianId: reservations.technicianId, date: reservations.slotDate, hour: reservations.slotHour,
		categoryId: services.categoryId, subcategoryId: requests.subcategoryId, address: requests.addressSnapshot,
	}).from(requests)
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.innerJoin(services, eq(services.id, requests.subcategoryId))
		.where(and(eq(requests.id, requestId), eq(requests.customerId, customerId), eq(requests.status, "confirmed"),
			isNull(requests.arrivedAt), isNull(reservations.releasedAt), eq(payments.status, "paid"), verifiedBooking()));
}

function availableReplacementSlots(database: Reader, booking: Awaited<ReturnType<typeof reschedulableBooking>>[number], date: string, now: Date, hour?: number) {
	const eligible = availableTechnicians(database, booking.categoryId, booking.address.pincode);
	return database.selectDistinct({ hour: slots.startHour }).from(eligible)
		.innerJoin(slots, and(eq(slots.technicianId, eligible.technicianId), eq(slots.date, date)))
		.where(and(eq(eligible.technicianId, booking.technicianId), eq(eligible.subcategoryId, booking.subcategoryId),
			unreservedSlot(database, booking.technicianId, date, slots.startHour, now), hour === undefined ? undefined : eq(slots.startHour, hour)));
}

export async function listRescheduleHours(database: Reader, customerId: string, requestId: string, date: string, now = new Date()) {
	const [booking] = await reschedulableBooking(database, customerId, requestId);
	if (!booking) return { ok: false as const };
	const clock = getAvailabilityClock(now);
	const rows = date >= clock.today ? await availableReplacementSlots(database, booking, date, now).orderBy(slots.startHour) : [];
	return { ok: true as const, hours: rows.map(({ hour }) => hour).filter((hour) => canAddAvailabilityHour(date, hour, clock)) };
}

export async function saveBookingReschedule(
	database: Database, customerId: string, input: z.infer<typeof saveRescheduleInput>, clock = () => new Date(),
) {
	return database.transaction(async (tx) => {
		const [booking] = await reschedulableBooking(tx, customerId, input.requestId).for("update", { of: requests });
		if (!booking) return "closed" as const;
		if (booking.date === input.date && booking.hour === input.hour) return "moved" as const;
		if (booking.date !== input.expectedDate || booking.hour !== input.expectedHour) return "changed" as const;
		await tx.select({ id: technicians.id }).from(technicians).where(eq(technicians.id, booking.technicianId)).for("update");
		const now = clock();
		if (!canAddAvailabilityHour(input.date, input.hour, getAvailabilityClock(now))) return "unavailable" as const;
		const [match] = await availableReplacementSlots(tx, booking, input.date, now, input.hour);
		if (!match) return "unavailable" as const;
		await tx.update(reservations).set({ releasedAt: now }).where(and(
			eq(reservations.technicianId, booking.technicianId), eq(reservations.slotDate, input.date),
			eq(reservations.slotHour, input.hour), isNull(reservations.releasedAt), isNull(reservations.confirmedAt),
			lte(reservations.expiresAt, now),
		));
		// Moving the unique reservation, request, and code state in one transaction keeps the old slot on any failure.
		await tx.update(reservations).set({ slotDate: input.date, slotHour: input.hour }).where(eq(reservations.requestId, input.requestId));
		await tx.update(requests).set({ slotDate: input.date, slotHour: input.hour }).where(eq(requests.id, input.requestId));
		await tx.delete(codes).where(eq(codes.requestId, input.requestId));
		await tx.insert(reschedules).values({
			requestId: input.requestId, fromDate: booking.date, fromHour: booking.hour, toDate: input.date, toHour: input.hour,
		});
		return "moved" as const;
	});
}

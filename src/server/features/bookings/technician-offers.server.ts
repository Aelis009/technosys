import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingReservations as reservations, customerBookingRequests as requests, subServiceCategories as services,
	technicianAvailabilitySlots as slots, technicianBookingOffers as offers, technicianProfiles as technicians,
} from "../../../db/schema.ts";
import { canAddAvailabilityHour, getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { notifyBookingAccepted } from "../../booking-notifications.server.ts";
import { bookingPaymentWindowMs } from "./customer-requests-model.ts";
import { availableTechnicians } from "./customer-requests.server.ts";
import { liveReservation, reservationBalances, unreservedSlot } from "./reservations.server.ts";

type Database = Omit<typeof db, "$client">;
type Owner = { id: string; technicianProfileId: string };
type Action = "accept" | "decline";
type Outcome = "accepted" | "declined" | "closed" | "unavailable" | "insufficient-coins";

const offerSummary = {
	id: requests.id,
	service: requests.serviceName,
	category: requests.categoryName,
	date: requests.slotDate,
	hour: requests.slotHour,
	city: sql<string>`${requests.addressSnapshot}->>'city'`,
	pin: sql<string>`${requests.addressSnapshot}->>'pincode'`,
	coins: requests.coinsRequired,
};

export async function readTechnicianBookingOffers(database: Database, owner: Owner, now = new Date()) {
	const technicianId = owner.technicianProfileId;
	const [incoming, waiting, wallet] = await Promise.all([
		database.select({ ...offerSummary, deadline: requests.expiresAt }).from(offers)
			.innerJoin(requests, eq(requests.id, offers.requestId))
			.where(and(eq(offers.technicianId, technicianId), isNull(offers.declinedAt), eq(requests.status, "searching"), gt(requests.expiresAt, now)))
			.orderBy(asc(requests.expiresAt), asc(requests.id)).limit(50),
		database.select({ ...offerSummary, deadline: reservations.expiresAt }).from(reservations)
			.innerJoin(requests, eq(requests.id, reservations.requestId))
			.where(and(eq(reservations.technicianId, technicianId), eq(requests.status, "accepted"), liveReservation(now)))
			.orderBy(asc(reservations.expiresAt), asc(requests.id)),
		reservationBalances(database, technicianId, now),
	]);
	const toClient = (row: (typeof incoming)[number]) => ({ ...row, deadline: row.deadline.getTime() });
	return { incoming: incoming.map(toClient), waiting: waiting.map(toClient), available: wallet.available, reserved: wallet.reserved, serverNow: now.getTime() };
}

export async function actOnTechnicianBookingOffer(
	database: Database, owner: Owner, requestId: string, action: Action, now = () => new Date(),
): Promise<Outcome> {
	const outcome = await database.transaction<Outcome | { customerId: string }>(async (tx) => {
		// All responses lock the request before touching offers or reservations.
		const [request] = await tx.select({
			id: requests.id, customerId: requests.customerId, status: requests.status, expiresAt: requests.expiresAt,
			declinedAt: offers.declinedAt, categoryId: services.categoryId,
			subcategoryId: requests.subcategoryId, address: requests.addressSnapshot,
			date: requests.slotDate, hour: requests.slotHour, coins: requests.coinsRequired,
		}).from(requests)
			.innerJoin(offers, and(eq(offers.requestId, requests.id), eq(offers.technicianId, owner.technicianProfileId)))
			.innerJoin(services, eq(services.id, requests.subcategoryId))
			.where(eq(requests.id, requestId)).for("update", { of: requests });
		if (!request) return "closed";

		// The profile lock also serializes slot edits and coin reservations for this technician.
		const [profile] = await tx.select({ id: technicians.id }).from(technicians).where(and(
			eq(technicians.id, owner.technicianProfileId), eq(technicians.userId, owner.id),
			eq(technicians.verificationStatus, "approved"), eq(technicians.activeStatus, "active"),
			isNull(technicians.archivedAt),
		)).for("update");
		if (!profile) return "unavailable";
		const timestamp = now();

		if (action === "accept" && request.status === "accepted") {
			const [existing] = await tx.select({ id: reservations.requestId }).from(reservations)
				.where(and(eq(reservations.requestId, request.id), eq(reservations.technicianId, profile.id), liveReservation(timestamp)));
			return existing ? "accepted" : "closed";
		}
		if (request.declinedAt) return action === "decline" ? "declined" : "closed";
		if (request.status !== "searching" || request.expiresAt <= timestamp) return "closed";

		if (action === "decline") {
			await tx.update(offers).set({ declinedAt: timestamp })
				.where(and(eq(offers.requestId, request.id), eq(offers.technicianId, profile.id)));
			const [remaining] = await tx.select({ id: offers.requestId }).from(offers)
				.where(and(eq(offers.requestId, request.id), isNull(offers.declinedAt))).limit(1);
			if (!remaining) {
				await tx.update(requests).set({
					status: "expired",
					expiresAt: sql`greatest(${requests.createdAt} + interval '1 millisecond', ${timestamp.toISOString()}::timestamptz)`,
				}).where(eq(requests.id, request.id));
			}
			return "declined";
		}

		if (!canAddAvailabilityHour(request.date, request.hour, getAvailabilityClock(timestamp))) return "unavailable";
		const eligible = availableTechnicians(tx, request.categoryId, request.address.pincode);
		const [match] = await tx.select({ id: eligible.technicianId }).from(eligible)
			.innerJoin(slots, and(eq(slots.technicianId, eligible.technicianId), eq(slots.date, request.date)))
			.where(and(
				eq(eligible.technicianId, profile.id), eq(eligible.subcategoryId, request.subcategoryId),
				eq(slots.startHour, request.hour), unreservedSlot(tx, profile.id, request.date, request.hour, timestamp),
			));
		if (!match) return "unavailable";
		if (!(await reservationBalances(tx, profile.id, timestamp, request.coins)).sufficient) return "insufficient-coins";

		// Expired holds already count as released. Clear their unique-index entries before reuse.
		await tx.update(reservations).set({ releasedAt: timestamp }).where(and(
			eq(reservations.technicianId, profile.id), isNull(reservations.releasedAt), isNull(reservations.confirmedAt), lte(reservations.expiresAt, timestamp),
		));
		const [reserved] = await tx.insert(reservations).values({
			requestId: request.id, technicianId: profile.id, slotDate: request.date, slotHour: request.hour,
			coins: request.coins, createdAt: timestamp, expiresAt: new Date(timestamp.getTime() + bookingPaymentWindowMs),
		}).onConflictDoNothing().returning({ id: reservations.requestId });
		if (!reserved) return "unavailable";
		await tx.update(requests).set({ status: "accepted" }).where(eq(requests.id, request.id));
		return { customerId: request.customerId };
	});
	if (typeof outcome === "string") return outcome;
	notifyBookingAccepted(outcome.customerId);
	return "accepted";
}

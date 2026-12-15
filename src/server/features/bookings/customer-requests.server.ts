import { alias } from "drizzle-orm/pg-core";
import { and, count, desc, eq, inArray, isNotNull, isNull, lte, not, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	addresses, bookingComplaints as complaints, bookingPayments as payments, bookingReservations as reservations, bookingReviews as reviews, customerBookingRequests as requests, serviceCategories as categories,
	subServiceCategories as services, technicianAvailabilitySlots as slots,
	technicianBookingOffers as offers, technicianProfiles as technicians,
	technicianServiceCategories as grants, technicianSubcategoryServices as offerings, users,
} from "../../../db/schema.ts";
import { canAddAvailabilityHour, getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { customerBookingReady, customerContactReady, customerOwnsAddress, nonblank, usableCustomerAddress } from "../customer/readiness.server.ts";
import {
	bookingRetryMs, bookingSearchMs, type bookingCoverageSchema, type bookingSlotsSchema, type sendBookingRequestSchema,
} from "./customer-requests-model.ts";
import { unreservedSlot } from "./reservations.server.ts";
import { unreadBookingChat } from "./booking-chat.server.ts";
import { bookingListPage, bookingPageSize } from "./booking-pagination.ts";
import { verifiedBooking } from "./paid-booking.server.ts";

type Database = Omit<typeof db, "$client">;
type Reader = Pick<Database, "select" | "selectDistinct">;
const technicianAddress = alias(addresses, "booking_technician_address");
const assignedTechnician = alias(users, "booking_assigned_technician");
const addressSelection = {
	id: addresses.id,
	label: addresses.label,
	addressLine: addresses.addressLine,
	street: addresses.street,
	houseNumber: addresses.houseNumber,
	area: addresses.area,
	city: addresses.city,
	state: addresses.state,
	pincode: addresses.pincode,
};

export function availableTechnicians(database: Reader, categoryId: string, pin: string | SQL<string>) {
	return database.select({
		technicianId: offerings.technicianId,
		subcategoryId: offerings.subcategoryId,
		categoryName: sql<string>`${categories.name}`.as("category_name"),
		name: services.name,
		description: services.description,
		charge: services.serviceChargePaise,
		coins: services.coinsRequired,
	}).from(offerings)
		.innerJoin(services, eq(services.id, offerings.subcategoryId))
		.innerJoin(categories, eq(categories.id, services.categoryId))
		.innerJoin(technicians, eq(technicians.id, offerings.technicianId))
		.innerJoin(grants, and(eq(grants.categoryId, categories.id), eq(grants.technicianId, technicians.id)))
		.innerJoin(technicianAddress, and(eq(technicianAddress.userId, technicians.userId), eq(technicianAddress.isDefault, true)))
		.where(and(
			eq(categories.id, categoryId), eq(categories.isActive, true), eq(services.isActive, true),
			isNotNull(services.serviceChargePaise), eq(grants.isEnabled, true), eq(offerings.isEnabled, true),
			eq(technicians.verificationStatus, "approved"), eq(technicians.activeStatus, "active"),
			isNull(technicians.archivedAt), eq(nonblank(technicianAddress.pincode), typeof pin === "string" ? pin.trim() : pin),
		)).as("eligible_booking_technicians");
}

async function ownedAddress(database: Reader, customerId: string, addressId: string) {
	const [address] = await database.select(addressSelection).from(addresses)
		.where(and(customerOwnsAddress(customerId), eq(addresses.id, addressId), usableCustomerAddress()));
	return address;
}

export async function customerBookingOptions(database: Reader, customerId: string) {
	const [[customer], saved] = await Promise.all([
		database.select({ contactReady: customerContactReady() }).from(users).where(eq(users.id, customerId)),
		database.select({
			...addressSelection, isDefault: addresses.isDefault,
			latitude: addresses.latitude, longitude: addresses.longitude,
		}).from(addresses)
			.where(and(customerOwnsAddress(customerId), usableCustomerAddress())).orderBy(desc(addresses.isDefault), addresses.label, addresses.id),
	]);
	const contactReady = customer?.contactReady ?? false;
	return { ready: contactReady && saved.length > 0, contactReady, addresses: saved };
}

function ownedBookingPin(database: Reader, customerId: string, addressId: string) {
	const pin = database.select({ pin: nonblank(addresses.pincode) }).from(addresses)
		.where(and(eq(addresses.id, addressId), customerOwnsAddress(customerId), usableCustomerAddress()));
	return sql<string>`(${pin})`;
}

export async function bookingCoverage(database: Reader, customerId: string, input: z.output<typeof bookingCoverageSchema>) {
	const eligible = availableTechnicians(database, input.categoryId, ownedBookingPin(database, customerId, input.addressId));
	const rows = await database.selectDistinct({
		id: eligible.subcategoryId, name: eligible.name, description: eligible.description, charge: eligible.charge,
	}).from(eligible).orderBy(eligible.name);
	return rows.flatMap((row) => row.charge === null ? [] : [{ ...row, charge: row.charge }]);
}

export async function bookingAvailableHours(database: Reader, customerId: string, input: z.output<typeof bookingSlotsSchema>, now = new Date()) {
	const clock = getAvailabilityClock(now);
	if (input.date < clock.today) return [];
	const eligible = availableTechnicians(database, input.categoryId, ownedBookingPin(database, customerId, input.addressId));
	const rows = await database.selectDistinct({ hour: slots.startHour }).from(eligible)
		.innerJoin(slots, and(eq(slots.technicianId, eligible.technicianId), eq(slots.date, input.date)))
		.where(and(eq(eligible.subcategoryId, input.subcategoryId), unreservedSlot(database, eligible.technicianId, input.date, slots.startHour, now)))
		.orderBy(slots.startHour);
	return rows.map(({ hour }) => hour).filter((hour) => canAddAvailabilityHour(input.date, hour, clock));
}

export async function listCustomerBookingRequests(database: Database, customerId: string, requestedPage = 1, now = new Date()) {
	const owned = eq(requests.customerId, customerId);
	const ended = or(
		inArray(requests.status, ["expired", "completed", "visit_only", "cancelled"]),
		and(eq(requests.status, "searching"), lte(requests.expiresAt, now)),
		and(eq(requests.status, "accepted"), or(
			isNotNull(reservations.releasedAt), isNull(reservations.expiresAt), lte(reservations.expiresAt, now),
		)),
	)!;
	const history = and(owned, ended);
	const current = and(owned, not(ended));

	return database.transaction(async (tx) => {
		const [{ total }] = await tx.select({ total: count() }).from(requests)
			.innerJoin(services, eq(services.id, requests.subcategoryId))
			.leftJoin(reservations, eq(reservations.requestId, requests.id))
			.where(history);
		const { page, offset } = bookingListPage(total, requestedPage);
		const selectRows = (filter: SQL | undefined) => tx.select({
			id: requests.id, status: requests.status, categoryId: services.categoryId, categoryName: requests.categoryName,
			addressId: requests.addressId, subcategoryId: requests.subcategoryId,
			address: requests.addressSnapshot,
			serviceName: requests.serviceName, charge: requests.serviceChargePaise, date: requests.slotDate, hour: requests.slotHour,
			imageUrl: services.imageUrl,
			expiresAt: requests.expiresAt, payUntil: reservations.expiresAt, reservationReleasedAt: reservations.releasedAt,
			paymentStatus: payments.status,
			arrivedAt: requests.arrivedAt,
			reviewRating: reviews.rating,
			complaintSubmitted: sql<boolean>`${complaints.requestId} is not null`,
			technicianName: assignedTechnician.name,
			technicianPhone: assignedTechnician.mobile,
			assignedId: technicians.id,
			unreadMessages: unreadBookingChat("customer"),
		}).from(requests).innerJoin(services, eq(services.id, requests.subcategoryId))
			.leftJoin(reservations, eq(reservations.requestId, requests.id))
			.leftJoin(payments, eq(payments.requestId, requests.id))
			.leftJoin(reviews, eq(reviews.requestId, requests.id))
			.leftJoin(complaints, eq(complaints.requestId, requests.id))
			.leftJoin(technicians, and(eq(technicians.id, reservations.technicianId), verifiedBooking()))
			.leftJoin(assignedTechnician, eq(assignedTechnician.id, technicians.userId))
			.where(filter).orderBy(desc(requests.createdAt), desc(requests.id));
		const [currentRows, historyRows] = await Promise.all([
			selectRows(current),
			total ? selectRows(history).limit(bookingPageSize).offset(offset) : [],
		]);
		const serialize = (rows: typeof currentRows) => rows.map(({ reservationReleasedAt, payUntil, assignedId, technicianName, technicianPhone, ...row }) => {
			const expiresAt = row.expiresAt.getTime();
			const paymentDeadline = payUntil?.getTime() ?? null;
			const status = row.status === "searching" && expiresAt <= now.getTime()
				? "expired" : row.status === "accepted" && (reservationReleasedAt || paymentDeadline === null || paymentDeadline <= now.getTime())
					? "payment-expired" : row.status;
			return {
				...row, status, expiresAt, paymentDeadline, retryAt: status === "expired" ? expiresAt + bookingRetryMs : null,
				technician: assignedId ? { name: technicianName, phone: technicianPhone } : null,
			};
		});
		return {
			serverNow: now.getTime(),
			current: serialize(currentRows),
			history: { rows: serialize(historyRows), page, total },
		};
	}, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function sendCustomerBookingRequest(
	database: Database,
	customerId: string,
	input: z.output<typeof sendBookingRequestSchema>,
	now = () => new Date(),
) {
	return database.transaction(async (tx) => {
		// Serializes retries even if the customer opens more than one tab.
		const [customer] = await tx.select({ ready: customerBookingReady() }).from(users)
			.where(eq(users.id, customerId)).for("update");
		if (!customer?.ready) return { ok: false as const, reason: "profile" as const };
		const address = await ownedAddress(tx, customerId, input.addressId);
		if (!address) return { ok: false as const, reason: "address" as const };
		const timestamp = now();
		const scope = and(eq(requests.customerId, customerId), eq(requests.subcategoryId, input.subcategoryId), eq(requests.addressId, address.id));
		await tx.update(requests).set({ status: "expired" })
			.where(and(scope, eq(requests.status, "searching"), lte(requests.expiresAt, timestamp)));
		const [latest] = await tx.select({
			id: requests.id, status: requests.status, expiresAt: requests.expiresAt,
			payUntil: reservations.expiresAt, releasedAt: reservations.releasedAt,
		}).from(requests).leftJoin(reservations, eq(reservations.requestId, requests.id))
			.where(scope).orderBy(desc(requests.createdAt), desc(requests.id)).limit(1);
		if (latest?.status === "searching" || (latest?.status === "accepted" && latest.payUntil && latest.payUntil > timestamp && !latest.releasedAt)) {
			return { ok: true as const, id: latest.id, reused: true };
		}
		if (latest?.status === "expired" && latest.expiresAt.getTime() + bookingRetryMs > timestamp.getTime()) {
			return { ok: false as const, reason: "cooldown" as const };
		}
		if (!canAddAvailabilityHour(input.date, input.hour, getAvailabilityClock(timestamp))) {
			return { ok: false as const, reason: "unavailable" as const };
		}
		const eligible = availableTechnicians(tx, input.categoryId, address.pincode);
		const matches = await tx.select({
			technicianId: eligible.technicianId, categoryName: eligible.categoryName, name: eligible.name,
			description: eligible.description, charge: eligible.charge, coins: eligible.coins,
		}).from(eligible)
			.innerJoin(slots, and(eq(slots.technicianId, eligible.technicianId), eq(slots.date, input.date)))
			.where(and(eq(eligible.subcategoryId, input.subcategoryId), eq(slots.startHour, input.hour),
				unreservedSlot(tx, eligible.technicianId, input.date, input.hour, timestamp)));
		const first = matches[0];
		if (first?.charge == null) return { ok: false as const, reason: "unavailable" as const };
		if (first.charge !== input.expectedChargePaise) return { ok: false as const, reason: "price" as const };
		const { id: addressId, ...addressSnapshot } = address;
		const [request] = await tx.insert(requests).values({
			customerId, addressId, addressSnapshot, subcategoryId: input.subcategoryId,
			categoryName: first.categoryName, serviceName: first.name, serviceDescription: first.description,
			serviceChargePaise: first.charge, coinsRequired: first.coins, slotDate: input.date, slotHour: input.hour,
			createdAt: timestamp, expiresAt: new Date(timestamp.getTime() + bookingSearchMs),
		}).returning({ id: requests.id });
		await tx.insert(offers).values(matches.map(({ technicianId }) => ({ requestId: request.id, technicianId })));
		return { ok: true as const, id: request.id, reused: false };
	});
}

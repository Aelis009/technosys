import { and, asc, eq, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	bookingPayments as payments, bookingReservations as reservations, customerBookingRequests as requests,
	subServiceCategories as services, technicianProfiles as technicians, technicianWallets as wallets,
} from "../../../db/schema.ts";
import { canAddAvailabilityHour, getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { type GatewayPayment, matchesCapturedPayment, validRazorpaySignature } from "../subscriptions/razorpay.server.ts";
import type { BookingGateway } from "./booking-razorpay.server.ts";
import { availableTechnicians } from "./customer-requests.server.ts";
import { liveReservation } from "./reservations.server.ts";

type Database = Omit<typeof db, "$client">;
type OrderGateway = Pick<BookingGateway, "keyId" | "createOrder">;
type VerifyGateway = Pick<BookingGateway, "fetchPayment">;
type RefundGateway = Pick<BookingGateway, "createRefund" | "fetchRefund">;
type Settlement = "paid" | "refund_pending" | "refund_review" | "refunded" | "unknown" | "invalid" | "awaiting_capture";
const minute = 60_000;
const orderReviewDelay = 2 * minute;
const refundRetryWindow = 24 * 60 * minute;
const orderReconciliationWindow = 7 * refundRetryWindow;
const receiptFor = (requestId: string) => `booking_${requestId.replaceAll("-", "")}`;

async function technicianCanFulfil(
	database: Pick<Database, "select" | "selectDistinct">, technicianId: string,
	request: { categoryId: string; subcategoryId: string; address: { pincode: string } },
) {
	const matching = availableTechnicians(database, request.categoryId, request.address.pincode);
	const [current] = await database.select({ id: matching.technicianId }).from(matching)
		.where(and(eq(matching.technicianId, technicianId), eq(matching.subcategoryId, request.subcategoryId)));
	return Boolean(current);
}

export async function beginBookingCheckout(
	database: Database, gateway: OrderGateway, customerId: string, requestId: string, now = () => new Date(),
) {
	const claim = await database.transaction(async (tx) => {
		const [request] = await tx.select({
			id: requests.id, status: requests.status, serviceChargePaise: requests.serviceChargePaise, serviceName: requests.serviceName,
			slotDate: requests.slotDate, slotHour: requests.slotHour, categoryId: services.categoryId,
			subcategoryId: requests.subcategoryId, address: requests.addressSnapshot,
		}).from(requests).innerJoin(services, eq(services.id, requests.subcategoryId))
			.where(and(eq(requests.id, requestId), eq(requests.customerId, customerId))).for("update", { of: requests });
		if (request?.status !== "accepted") return { ok: false as const, reason: "closed" as const };
		const timestamp = now();
		const [hold] = await tx.select({ deadline: reservations.expiresAt, technicianId: reservations.technicianId }).from(reservations)
			.where(and(eq(reservations.requestId, request.id), liveReservation(timestamp)));
		if (!hold || !canAddAvailabilityHour(request.slotDate, request.slotHour, getAvailabilityClock(timestamp))) {
			return { ok: false as const, reason: "closed" as const };
		}
		if (!await technicianCanFulfil(tx, hold.technicianId, request)) return { ok: false as const, reason: "unavailable" as const };
		const [payment] = await tx.select().from(payments).where(eq(payments.requestId, request.id));
		if (payment && (payment.status !== "open" || !payment.providerOrderId || payment.amountPaise !== request.serviceChargePaise)) {
			return { ok: false as const, reason: "review" as const };
		}
		if (!payment) {
			await tx.insert(payments).values({ requestId, amountPaise: request.serviceChargePaise, status: "creating", createdAt: timestamp });
		}
		return {
			ok: true as const, orderId: payment?.providerOrderId, amount: request.serviceChargePaise,
			name: request.serviceName, deadline: hold.deadline.getTime(),
		};
	});
	if (!claim.ok) return claim;
	let orderId = claim.orderId;
	if (!orderId) {
		try {
			// Razorpay order creation has no retry guarantee relied on here. Never re-POST an ambiguous intent.
			orderId = await gateway.createOrder(claim.amount, receiptFor(requestId));
			const [bound] = await database.update(payments).set({ providerOrderId: orderId, status: "open", nextCheckAt: new Date(now().getTime() + minute) })
				.where(and(eq(payments.requestId, requestId), eq(payments.status, "creating"))).returning({ id: payments.requestId });
			if (!bound) return { ok: false as const, reason: "review" as const };
		} catch {
			await database.update(payments).set({ status: "review" })
				.where(and(eq(payments.requestId, requestId), eq(payments.status, "creating")));
			return { ok: false as const, reason: "review" as const };
		}
	}
	const timestamp = now().getTime();
	if (claim.deadline <= timestamp) return { ok: false as const, reason: "closed" as const };
	return {
		ok: true as const, orderId, keyId: gateway.keyId, amount: claim.amount, name: claim.name,
		expiresInSeconds: Math.floor((claim.deadline - timestamp) / 1000),
	};
}

async function settleVerifiedCapture(
	database: Database, requestId: string, payment: GatewayPayment, now: () => Date,
): Promise<Settlement> {
	return database.transaction(async (tx) => {
		const [request] = await tx.select({
			status: requests.status, charge: requests.serviceChargePaise, categoryId: services.categoryId,
			subcategoryId: requests.subcategoryId, address: requests.addressSnapshot,
		}).from(requests).innerJoin(services, eq(services.id, requests.subcategoryId))
			.where(eq(requests.id, requestId)).for("update", { of: requests });
		const [record] = await tx.select().from(payments).where(eq(payments.requestId, requestId)).for("update");
		if (!request || !record || record.providerOrderId !== payment.order_id || record.amountPaise !== request.charge) return "invalid";
		if (record.providerPaymentId) {
			if (record.providerPaymentId !== payment.id) return "invalid";
			if (record.status === "paid" || record.status === "refund_pending" || record.status === "refund_review" || record.status === "refunded") {
				return record.status;
			}
			return "invalid";
		}
		if (!matchesCapturedPayment({ providerOrderId: payment.order_id, pricePaise: record.amountPaise }, payment)) {
			return payment.status === "authorized" && payment.amount === record.amountPaise && payment.currency === "INR"
				? "awaiting_capture" : "invalid";
		}

		const [hold] = await tx.select().from(reservations).where(eq(reservations.requestId, requestId));
		let eligible = false;
		if (hold && request.status === "accepted") {
			// Match the acceptance/schedule lock order: request, then technician profile.
			await tx.select({ id: technicians.id }).from(technicians).where(eq(technicians.id, hold.technicianId)).for("update");
			eligible = await technicianCanFulfil(tx, hold.technicianId, request);
		}
		if (eligible && hold && Number(hold.coins) > 0) {
			await tx.select({ id: wallets.technicianId }).from(wallets).where(eq(wallets.technicianId, hold.technicianId)).for("update");
		}
		const [currentHold] = await tx.select().from(reservations).where(eq(reservations.requestId, requestId));
		const timestamp = now();
		let confirmed = false;
		if (eligible && currentHold && !currentHold.releasedAt && !currentHold.confirmedAt
			&& currentHold.expiresAt > timestamp && canAddAvailabilityHour(currentHold.slotDate, currentHold.slotHour, getAvailabilityClock(timestamp))) {
			if (Number(currentHold.coins) === 0) {
				confirmed = true;
			} else {
				// The confirmed reservation is the immutable amount/timestamp record for this debit.
				const [debit] = await tx.update(wallets).set({
					balance: sql`${wallets.balance} - ${currentHold.coins}::numeric`, updatedAt: timestamp,
				}).where(and(eq(wallets.technicianId, currentHold.technicianId), gte(wallets.balance, currentHold.coins)))
					.returning({ id: wallets.technicianId });
				confirmed = Boolean(debit);
			}
		}
		const status = confirmed ? "paid" : "refund_pending";
		await tx.update(payments).set({ status, providerPaymentId: payment.id, capturedAt: timestamp, nextCheckAt: timestamp })
			.where(eq(payments.requestId, requestId));
		if (confirmed) {
			await tx.update(reservations).set({ confirmedAt: timestamp }).where(eq(reservations.requestId, requestId));
			await tx.update(requests).set({ status: "confirmed" }).where(eq(requests.id, requestId));
		} else if (currentHold) {
			await tx.update(reservations).set({ releasedAt: timestamp })
				.where(and(eq(reservations.requestId, requestId), isNull(reservations.releasedAt), isNull(reservations.confirmedAt)));
		}
		return status;
	});
}

export async function verifyBookingPayment(
	database: Database, gateway: VerifyGateway, proof: {
		orderId: string; paymentId: string;
		checkout?: { customerId: string; requestId: string; signature: string; keySecret: string };
	}, now = () => new Date(),
): Promise<Settlement> {
	const { checkout } = proof;
	const [record] = await database.select({
		requestId: payments.requestId, orderId: payments.providerOrderId,
	}).from(payments).innerJoin(requests, eq(requests.id, payments.requestId)).where(and(
		eq(payments.providerOrderId, proof.orderId),
		checkout ? and(eq(requests.customerId, checkout.customerId), eq(requests.id, checkout.requestId)) : undefined,
	));
	if (!record?.orderId) return "unknown";
	if (checkout && !validRazorpaySignature(`${record.orderId}|${proof.paymentId}`, checkout.signature, checkout.keySecret)) return "invalid";
	const payment = await gateway.fetchPayment(proof.paymentId);
	if (payment.id !== proof.paymentId || payment.order_id !== record.orderId) return "invalid";
	return settleVerifiedCapture(database, record.requestId, payment, now);
}

async function checkProviderOrder(
	database: Database, gateway: Pick<BookingGateway, "orderPayments" | "fetchPayment">,
	orderId: string, amountPaise: number, clock = () => new Date(),
): Promise<Settlement> {
	const captured = (await gateway.orderPayments(orderId))
		.filter((payment) => matchesCapturedPayment({ providerOrderId: orderId, pricePaise: amountPaise }, payment));
	if (captured.length > 1) throw new Error("More than one captured payment on a booking order.");
	return captured[0] ? verifyBookingPayment(database, gateway, { orderId, paymentId: captured[0].id }, clock) : "awaiting_capture";
}

export async function checkOwnedBookingPayment(
	database: Database, gateway: Pick<BookingGateway, "orderPayments" | "fetchPayment">, customerId: string, requestId: string,
	clock = () => new Date(),
): Promise<Settlement> {
	const [record] = await database.select({ status: payments.status, orderId: payments.providerOrderId, amount: payments.amountPaise })
		.from(payments).innerJoin(requests, eq(requests.id, payments.requestId))
		.where(and(eq(requests.customerId, customerId), eq(requests.id, requestId)));
	if (!record?.orderId) return "unknown";
	if (record.status === "open") return checkProviderOrder(database, gateway, record.orderId, record.amount, clock);
	if (record.status === "paid" || record.status === "refund_pending" || record.status === "refunded" || record.status === "refund_review") {
		return record.status;
	}
	return "unknown";
}

export async function reconcileBookingRefund(
	database: Database, gateway: RefundGateway, requestId: string, now = new Date(),
) {
	const [payment] = await database.select().from(payments).where(eq(payments.requestId, requestId));
	if (payment?.status !== "refund_pending" || !payment.capturedAt || !payment.providerPaymentId) return;

	// Never issue a fresh refund key. If an unbound attempt stays ambiguous, hand it to support.
	if (!payment.providerRefundId && now.getTime() - payment.capturedAt.getTime() >= refundRetryWindow) {
		await database.update(payments).set({ status: "refund_review" }).where(and(
			eq(payments.requestId, requestId), eq(payments.status, "refund_pending"), isNull(payments.providerRefundId),
		));
		return;
	}
	const refund = payment.providerRefundId
		? await gateway.fetchRefund(payment.providerPaymentId, payment.providerRefundId)
		: await gateway.createRefund(payment.providerPaymentId, payment.amountPaise, receiptFor(requestId));
	if (refund.amount !== payment.amountPaise || refund.payment_id !== payment.providerPaymentId
		|| refund.currency !== "INR" || (payment.providerRefundId && refund.id !== payment.providerRefundId)) {
		throw new Error("Booking refund differs from the captured payment.");
	}
	await database.update(payments).set({
		providerRefundId: refund.id,
		status: refund.status === "processed" ? "refunded" : refund.status === "failed" ? "refund_review" : "refund_pending",
		refundedAt: refund.status === "processed" ? now : null,
	}).where(and(
		eq(payments.requestId, requestId), eq(payments.status, "refund_pending"),
		or(isNull(payments.providerRefundId), eq(payments.providerRefundId, refund.id)),
	));
}

export async function reconcileBookingPayments(database: Database, gateway: BookingGateway, clock = () => new Date()) {
	const now = clock();
	await database.update(payments).set({ status: "review" })
		.where(and(eq(payments.status, "creating"), lt(payments.createdAt, new Date(now.getTime() - orderReviewDelay))));
	const due = await database.select().from(payments).where(and(
		lte(payments.nextCheckAt, now),
		or(eq(payments.status, "refund_pending"), and(eq(payments.status, "open"), gte(payments.createdAt, new Date(now.getTime() - orderReconciliationWindow)))),
	)).orderBy(asc(payments.nextCheckAt), asc(payments.requestId)).limit(50);
	let errors = 0;
	for (const record of due) {
		const [claim] = await database.update(payments).set({ nextCheckAt: new Date(now.getTime() + 2 * minute) })
			.where(and(eq(payments.requestId, record.requestId), eq(payments.status, record.status), lte(payments.nextCheckAt, now)))
			.returning({ id: payments.requestId });
		if (!claim) continue;
		try {
			const orderId = record.providerOrderId;
			if (record.status === "open" && orderId) {
				const result = await checkProviderOrder(database, gateway, orderId, record.amountPaise, clock);
				if (result === "invalid" || result === "unknown") throw new Error("Booking payment did not match the order.");
			} else {
				await reconcileBookingRefund(database, gateway, record.requestId, clock());
			}
		} catch {
			errors++;
			console.error("Booking payment reconciliation needs retry or review:", record.requestId);
		}
	}
	return { checked: due.length, errors };
}

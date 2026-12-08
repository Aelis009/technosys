import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { checkoutProofInput } from "../subscriptions/model.ts";
import { bookingCoverageSchema, bookingSlotsSchema, sendBookingRequestSchema } from "./customer-requests-model.ts";

async function customerContext() {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("customer");
	if (user.roles.includes("admin") || user.roles.includes("technician")) throw new AuthorizationError();
	const { db } = await import("../../../db/index.ts");
	return { db, customerId: user.id };
}

export const getCustomerBookingOptions = createServerFn({ method: "GET" }).handler(async () => {
	const { db, customerId } = await customerContext();
	const { customerBookingOptions } = await import("./customer-requests.server.ts");
	return customerBookingOptions(db, customerId);
});

export const getBookingCoverage = createServerFn({ method: "GET" })
	.validator(bookingCoverageSchema).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingCoverage } = await import("./customer-requests.server.ts");
		return bookingCoverage(db, customerId, data);
	});

export const getBookingAvailableHours = createServerFn({ method: "GET" })
	.validator(bookingSlotsSchema).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingAvailableHours } = await import("./customer-requests.server.ts");
		return bookingAvailableHours(db, customerId, data);
	});

export const getCustomerBookingRequests = createServerFn({ method: "GET" }).handler(async () => {
	const { db, customerId } = await customerContext();
	const { listCustomerBookingRequests } = await import("./customer-requests.server.ts");
	const { getBookingRazorpayConfig } = await import("./booking-razorpay.server.ts");
	return { ...await listCustomerBookingRequests(db, customerId), checkoutEnabled: getBookingRazorpayConfig()?.checkoutEnabled ?? false };
});

export const sendBookingRequest = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(sendBookingRequestSchema).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { sendCustomerBookingRequest } = await import("./customer-requests.server.ts");
		return sendCustomerBookingRequest(db, customerId, data);
	});

const checkoutRequest = z.strictObject({ requestId: z.guid().toLowerCase() });

export const startCustomerBookingCheckout = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(checkoutRequest).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingRazorpay, getBookingRazorpayConfig } = await import("./booking-razorpay.server.ts");
		const config = getBookingRazorpayConfig();
		if (!config?.checkoutEnabled) return { ok: false as const, reason: "disabled" as const };
		const { beginBookingCheckout } = await import("./booking-payments.server.ts");
		return beginBookingCheckout(db, bookingRazorpay(config), customerId, data.requestId);
	});

export const verifyCustomerBookingCheckout = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(checkoutProofInput.extend(checkoutRequest.shape)).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingRazorpay, getBookingRazorpayConfig } = await import("./booking-razorpay.server.ts");
		const config = getBookingRazorpayConfig();
		if (!config) return "awaiting_capture" as const;
		const { verifyBookingPayment } = await import("./booking-payments.server.ts");
		return verifyBookingPayment(db, bookingRazorpay(config), {
			orderId: data.orderId, paymentId: data.paymentId,
			checkout: { customerId, requestId: data.requestId, signature: data.signature, keySecret: config.secret },
		});
	});

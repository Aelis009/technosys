import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { checkoutProofInput } from "../subscriptions/model.ts";
import { bookingPageSearch } from "./booking-pagination.ts";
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

async function bookingCheckoutConfig() {
	const { getRequest } = await import("@tanstack/react-start/server");
	const host = new URL(getRequest().url).hostname;
	const { getBookingRazorpayConfig } = await import("./booking-razorpay.server.ts");
	return getBookingRazorpayConfig(["localhost", "127.0.0.1", "[::1]"].includes(host));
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

export const getCustomerBookingRequests = createServerFn({ method: "GET" })
	.validator(z.object({ page: bookingPageSearch })).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { listCustomerBookingRequests } = await import("./customer-requests.server.ts");
		return {
			...await listCustomerBookingRequests(db, customerId, data.page),
			checkoutEnabled: (await bookingCheckoutConfig())?.checkoutEnabled ?? false,
		};
	});

export const sendBookingRequest = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(sendBookingRequestSchema).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { sendCustomerBookingRequest } = await import("./customer-requests.server.ts");
		return sendCustomerBookingRequest(db, customerId, data);
	});

const ownedBookingRequest = z.strictObject({ requestId: z.guid().toLowerCase() });

export const cancelCustomerBooking = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(ownedBookingRequest).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { cancelPaidBooking } = await import("./booking-cancellation.server.ts");
		return cancelPaidBooking(db, customerId, data.requestId);
	});

export const startCustomerBookingCheckout = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(ownedBookingRequest).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingRazorpay } = await import("./booking-razorpay.server.ts");
		const config = await bookingCheckoutConfig();
		if (!config?.checkoutEnabled) return { ok: false as const, reason: "disabled" as const };
		const { beginBookingCheckout } = await import("./booking-payments.server.ts");
		return beginBookingCheckout(db, bookingRazorpay(config), customerId, data.requestId);
	});

export const verifyCustomerBookingCheckout = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(checkoutProofInput.extend(ownedBookingRequest.shape)).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { bookingRazorpay } = await import("./booking-razorpay.server.ts");
		const config = await bookingCheckoutConfig();
		if (!config) return "awaiting_capture" as const;
		const { verifyBookingPayment } = await import("./booking-payments.server.ts");
		return verifyBookingPayment(db, bookingRazorpay(config), {
			orderId: data.orderId, paymentId: data.paymentId,
			checkout: { customerId, requestId: data.requestId, signature: data.signature, keySecret: config.secret },
		});
	});

export const checkCustomerBookingPayment = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(ownedBookingRequest).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const config = await bookingCheckoutConfig();
		if (!config) return "unknown" as const;
		const { bookingRazorpay } = await import("./booking-razorpay.server.ts");
		const { checkOwnedBookingPayment } = await import("./booking-payments.server.ts");
		return checkOwnedBookingPayment(db, bookingRazorpay(config), customerId, data.requestId);
	});

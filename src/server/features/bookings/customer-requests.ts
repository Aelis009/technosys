import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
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
	return listCustomerBookingRequests(db, customerId);
});

export const sendBookingRequest = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(sendBookingRequestSchema).handler(async ({ data }) => {
		const { db, customerId } = await customerContext();
		const { sendCustomerBookingRequest } = await import("./customer-requests.server.ts");
		return sendCustomerBookingRequest(db, customerId, data);
	});

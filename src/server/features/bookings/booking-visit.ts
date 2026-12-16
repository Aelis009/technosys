import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { bookingComplaintInput, bookingReviewInput, rescheduleDateInput, saveRescheduleInput, sendVisitCodeInput, verifyVisitCodeInput } from "./booking-visit-model.ts";

async function customerId() {
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("customer");
	if (user.roles.includes("admin") || user.roles.includes("technician")) throw new AuthorizationError();
	return user.id;
}

export const requestBookingVisitCode = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(sendVisitCodeInput).handler(async ({ data }) => {
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const technician = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { serviceEmailSender } = await import("../../email.server.ts");
		const { sendVisitCode } = await import("./booking-visit.server.ts");
		return sendVisitCode(db, technician.technicianProfileId, data, getServerEnv().OTP_SECRET,
			(...args) => serviceEmailSender()(...args));
	});

export const verifyBookingVisitCode = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(verifyVisitCodeInput).handler(async ({ data }) => {
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const technician = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { verifyVisitCode } = await import("./booking-visit.server.ts");
		const result = await verifyVisitCode(db, technician.technicianProfileId, data, getServerEnv().OTP_SECRET);
		if (result === "verified" && data.stage === "completion" && data.outcome === "completed") {
			await import("./booking-invoices.server.ts")
				.then(({ deliverBookingInvoice }) => deliverBookingInvoice(db, data.requestId))
				.catch(() => console.error("Booking invoice delivery could not start; it remains queued."));
		}
		return result;
	});

export const getBookingRescheduleHours = createServerFn({ method: "GET" }).validator(rescheduleDateInput).handler(async ({ data }) => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const id = await customerId();
	const { db } = await import("../../../db/index.ts");
	const { listRescheduleHours } = await import("./booking-reschedule.server.ts");
	return listRescheduleHours(db, id, data.requestId, data.date);
});

export const rescheduleBooking = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(saveRescheduleInput).handler(async ({ data }) => {
		const id = await customerId();
		const { db } = await import("../../../db/index.ts");
		const { saveBookingReschedule } = await import("./booking-reschedule.server.ts");
		return saveBookingReschedule(db, id, data);
	});

export const reviewBooking = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(bookingReviewInput).handler(async ({ data }) => {
		const id = await customerId();
		const { db } = await import("../../../db/index.ts");
		const { saveBookingReview } = await import("./booking-feedback.server.ts");
		return saveBookingReview(db, id, data);
	});

export const getPublicBookingReviews = createServerFn({ method: "GET" }).validator(z.guid().toLowerCase()).handler(async ({ data }) => {
	const { db } = await import("../../../db/index.ts");
	const { readServiceReviews } = await import("./booking-feedback.server.ts");
	return readServiceReviews(db, data);
});

export const complainAboutBooking = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(bookingComplaintInput).handler(async ({ data }) => {
		const id = await customerId();
		const { db } = await import("../../../db/index.ts");
		const { saveBookingComplaint } = await import("./booking-feedback.server.ts");
		return saveBookingComplaint(db, id, data);
	});

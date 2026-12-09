import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const adminFeedbackSearch = z.object({
	tab: z.literal("complaints").optional().catch(undefined),
	page: z.coerce.number().int().min(2).max(100_000).optional().catch(undefined),
});

export const getAdminBookingFeedback = createServerFn({ method: "GET" })
	.validator(adminFeedbackSearch)
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { readAdminBookingFeedback } = await import("../bookings/booking-feedback.server.ts");
		return readAdminBookingFeedback(db, data.tab ?? "reviews", data.page ?? 1);
	});

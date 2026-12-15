import { z } from "zod";
import { bookingPageSearch } from "./booking-pagination.ts";

export const technicianBookingView = z.enum(["active", "completed", "cancelled"]);
export const technicianBookingsSearch = z.object({
	view: technicianBookingView.catch("active").default("active"),
	page: bookingPageSearch,
});
export const technicianFeedbackPageSize = 12;
export const technicianFeedbackSearch = z.object({ page: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined) });

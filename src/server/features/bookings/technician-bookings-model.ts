import { z } from "zod";

export const technicianBookingView = z.enum(["active", "completed", "cancelled"]);
export const technicianFeedbackPageSize = 12;
export const technicianFeedbackSearch = z.object({ page: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined) });

import { z } from "zod";
import { availabilityDateSchema, availabilityHours } from "#/features/technician/availabilitySchedule";

const requestId = z.guid().toLowerCase();
export const visitStage = z.enum(["arrival", "completion"]);
export const visitOutcome = z.enum(["completed", "visit_only"]);
export const sendVisitCodeInput = z.discriminatedUnion("stage", [
	z.strictObject({ requestId, stage: z.literal("arrival") }),
	z.strictObject({ requestId, stage: z.literal("completion"), outcome: visitOutcome }),
]);
const code = z.string().trim().regex(/^[0-9]{6}$/);
export const verifyVisitCodeInput = z.discriminatedUnion("stage", [
	z.strictObject({ requestId, stage: z.literal("arrival"), code }),
	z.strictObject({ requestId, stage: z.literal("completion"), code, outcome: visitOutcome }),
]);
export const rescheduleDateInput = z.strictObject({ requestId, date: availabilityDateSchema });
export const saveRescheduleInput = rescheduleDateInput.extend({
	hour: z.number().int().min(availabilityHours[0]).max(availabilityHours.at(-1)!),
	expectedDate: availabilityDateSchema,
	expectedHour: z.number().int().min(availabilityHours[0]).max(availabilityHours.at(-1)!),
});
export const bookingReviewInput = z.strictObject({
	requestId, rating: z.number().int().min(1).max(5),
	comment: z.string().trim().max(1000).refine((value) => !value.includes("\0")).optional(),
});
export const bookingComplaintInput = z.strictObject({
	requestId,
	message: z.string().trim().min(1).max(1000).refine((value) => !value.includes("\0")),
});

export const visitCodeMinutes = 10;
export const visitCodeResendSeconds = 60;
export type VisitStage = z.infer<typeof visitStage>;
export type VisitOutcome = z.infer<typeof visitOutcome>;

import { z } from "zod";
import { availabilityDateSchema, availabilityHours } from "#/features/technician/availabilitySchedule";

const id = z.guid().toLowerCase();
const coverageFields = { addressId: id, categoryId: id };
export const bookingCoverageSchema = z.strictObject(coverageFields);
const slotFields = { ...coverageFields, subcategoryId: id, date: availabilityDateSchema };
export const bookingSlotsSchema = z.strictObject(slotFields);
export const sendBookingRequestSchema = z.strictObject({
	...slotFields,
	hour: z.number().int().min(availabilityHours[0]).max(availabilityHours.at(-1)!),
	expectedChargePaise: z.number().int().min(100).max(2_147_483_647),
});

export const bookingSearchMs = 5 * 60 * 1000;
export const bookingRetryMs = 5 * 60 * 1000;
export const bookingPaymentWindowMs = 5 * 60 * 1000;

export function bookingSlotLabel(hour: number) {
	const time = (value: number) => `${value % 12 || 12}:00 ${value < 12 ? "AM" : "PM"}`;
	return `${time(hour)} – ${time(hour + 1)}`;
}

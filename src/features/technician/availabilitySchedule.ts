import { z } from "zod";

export const availabilityTimeZone = "Asia/Kolkata";
const firstHour = 8;
const lastHour = 19;
export const availabilityHours = Array.from(
	{ length: lastHour - firstHour + 1 },
	(_, index) => firstHour + index,
);

export const availabilityDateSchema = z.iso.date();
export const availabilityReadSchema = z.strictObject({
	date: availabilityDateSchema.optional(),
});
export const availabilitySaveSchema = z.strictObject({
	date: availabilityDateSchema,
	hours: z
		.array(z.number().int().min(firstHour).max(lastHour))
		.max(availabilityHours.length)
		.refine((hours) => new Set(hours).size === hours.length, {
			message: "Choose each slot only once.",
		}),
});

export type AvailabilityReadInput = z.infer<typeof availabilityReadSchema>;
export type AvailabilitySaveInput = z.infer<typeof availabilitySaveSchema>;

const localClock = new Intl.DateTimeFormat("en-GB", {
	timeZone: availabilityTimeZone,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	hourCycle: "h23",
});

export function getAvailabilityClock(now: Date) {
	const parts = localClock.formatToParts(now);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((value) => value.type === type)?.value;
	return {
		today: `${part("year")}-${part("month")}-${part("day")}`,
		hour: Number(part("hour")),
	};
}

export function canAddAvailabilityHour(
	date: string,
	hour: number,
	clock: ReturnType<typeof getAvailabilityClock>,
) {
	return date > clock.today || (date === clock.today && hour > clock.hour);
}

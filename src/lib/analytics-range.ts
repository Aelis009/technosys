import { z } from "zod";

const dayMs = 86_400_000;
const indiaOffsetMs = 330 * 60_000;
const maxDays = 366;

function dayStart(date: string) {
	return Date.parse(`${date}T00:00:00Z`);
}

function isoDay(time: number) {
	return new Date(time).toISOString().slice(0, 10);
}

export const analyticsRangeInput = z.object({
	preset: z.union([z.enum(["7", "30", "custom"]), z.literal(7), z.literal(30)])
		.transform((value) => value === 7 ? "7" : value === 30 ? "30" : value).optional(),
	from: z.iso.date().optional(),
	to: z.iso.date().optional(),
}).superRefine(({ preset, from, to }, context) => {
	if (preset !== "custom") return;
	if (!from || !to || dayStart(from) > dayStart(to) || dayStart(to) - dayStart(from) >= maxDays * dayMs) {
		context.addIssue({ code: "custom", path: ["to"], message: "Choose a valid date range of up to 366 days." });
	}
});

export type AnalyticsRange = z.output<typeof analyticsRangeInput>;

export function resolveAnalyticsRange(input: AnalyticsRange, now = new Date()) {
	const today = isoDay(now.getTime() + indiaOffsetMs);
	const to = input.preset === "custom" && input.to ? input.to : today;
	const from = input.preset === "custom" && input.from
		? input.from
		: isoDay(dayStart(to) - (input.preset === "7" ? 6 : 29) * dayMs);
	const first = dayStart(from);
	const last = dayStart(to);
	const days = Array.from({ length: Math.round((last - first) / dayMs) + 1 }, (_, index) => isoDay(first + index * dayMs));
	return { from, to, start: new Date(first - indiaOffsetMs), end: new Date(last + dayMs - indiaOffsetMs), days };
}

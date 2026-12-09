import assert from "node:assert/strict";
import { test } from "node:test";
import { analyticsRangeInput, resolveAnalyticsRange } from "./analytics-range.ts";

test("analytics presets use the IST calendar and include today", () => {
	const now = new Date("2026-12-09T19:00:00Z");
	const week = resolveAnalyticsRange(analyticsRangeInput.parse({ preset: 7 }), now);
	assert.equal(week.from, "2026-12-04");
	assert.equal(week.to, "2026-12-10");
	assert.equal(week.days.length, 7);
	assert.equal(week.start.toISOString(), "2026-12-03T18:30:00.000Z");
	assert.equal(week.end.toISOString(), "2026-12-10T18:30:00.000Z");
	assert.equal(resolveAnalyticsRange({}, now).days.length, 30);
});

test("custom analytics dates are inclusive, valid, and bounded", () => {
	const day = analyticsRangeInput.parse({ preset: "custom", from: "2028-02-29", to: "2028-02-29" });
	assert.deepEqual(resolveAnalyticsRange(day).days, ["2028-02-29"]);
	assert.equal(analyticsRangeInput.safeParse({ ...day, from: "2027-02-29" }).success, false);
	assert.equal(analyticsRangeInput.safeParse({ ...day, to: "2028-02-28" }).success, false);
	assert.equal(analyticsRangeInput.safeParse({ ...day, to: "2029-10-29" }).success, false);
});

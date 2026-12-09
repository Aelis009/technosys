import { liveQuery } from "#/features/live/live-query";
import type { AnalyticsRange } from "#/lib/analytics-range";
import { getTechnicianAnalytics } from "#/server/features/analytics/technician-analytics";

export function technicianAnalyticsQuery(scope: string, technicianId: string, range: AnalyticsRange) {
	const preset = range.preset ?? "30";
	const data: AnalyticsRange = preset === "custom" ? { preset, from: range.from, to: range.to } : { preset };
	return liveQuery(
		scope, ["technician-analytics", technicianId, data], ["booking", "admin", "wallet", "profile", "catalog"],
		async ({ signal }) => {
			const result = await getTechnicianAnalytics({ data, signal });
			if (result.technicianId !== technicianId) throw new Error("The technician account changed.");
			return result;
		},
	);
}

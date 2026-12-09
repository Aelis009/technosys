import { liveQuery } from "#/features/live/live-query";
import type { AnalyticsRange } from "#/lib/analytics-range";
import { getAdminDashboardAnalytics } from "#/server/features/admin/dashboard-analytics";

export function adminDashboardQuery(scope: string, range: AnalyticsRange) {
	return {
		...liveQuery(scope, ["admin-dashboard", range], ["analytics", "admin", "catalog"],
			({ signal }) => getAdminDashboardAnalytics({ data: range, signal })),
		// A deadline can expire without a database write or live event.
		refetchInterval: 60_000,
	};
}

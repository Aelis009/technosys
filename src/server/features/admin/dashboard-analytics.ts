import { createServerFn } from "@tanstack/react-start";
import { analyticsRangeInput, resolveAnalyticsRange } from "../../../lib/analytics-range.ts";

export const getAdminDashboardAnalytics = createServerFn({ method: "GET" })
	.validator(analyticsRangeInput)
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { readAdminDashboardAnalytics } = await import("./dashboard-analytics.server.ts");
		const now = new Date();
		return db.transaction(
			(tx) => readAdminDashboardAnalytics(tx, resolveAnalyticsRange(data, now), now),
			{ isolationLevel: "repeatable read", accessMode: "read only" },
		);
	});

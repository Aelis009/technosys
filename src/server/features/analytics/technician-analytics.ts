import { createServerFn } from "@tanstack/react-start";
import { analyticsRangeInput } from "#/lib/analytics-range";

export const getTechnicianAnalytics = createServerFn({ method: "GET" })
	.validator(analyticsRangeInput)
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const owner = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { readTechnicianAnalytics } = await import("./technician-analytics.server.ts");
		return db.transaction((tx) => readTechnicianAnalytics(tx, owner.technicianProfileId, data), {
			isolationLevel: "repeatable read",
			accessMode: "read only",
		});
	});

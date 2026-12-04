import { createServerFn } from "@tanstack/react-start";
import {
	availabilityReadSchema,
	availabilitySaveSchema,
} from "../../../features/technician/availabilitySchedule.ts";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

export const getOwnAvailabilitySchedule = createServerFn({ method: "GET" })
	.validator((raw: unknown) => availabilityReadSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireApprovedActiveTechnician } = await import(
			"../../auth/guards.ts"
		);
		const owner = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { readAvailabilitySchedule } = await import(
			"./availabilitySchedule.server.ts"
		);
		return readAvailabilitySchedule(db, owner, data);
	});

export const saveOwnAvailabilitySchedule = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => availabilitySaveSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireApprovedActiveTechnician } = await import(
			"../../auth/guards.ts"
		);
		const owner = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { saveAvailabilitySchedule } = await import(
			"./availabilitySchedule.server.ts"
		);
		return saveAvailabilitySchedule(db, owner, data);
	});

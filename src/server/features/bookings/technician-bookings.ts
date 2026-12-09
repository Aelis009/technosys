import { createServerFn } from "@tanstack/react-start";
import { technicianBookingView } from "./technician-bookings-model.ts";

export const getTechnicianBookings = createServerFn({ method: "GET" })
	.validator(technicianBookingView).handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const owner = await requireApprovedActiveTechnician();
		const { db } = await import("../../../db/index.ts");
		const { readTechnicianBookings } = await import("./technician-bookings.server.ts");
		return readTechnicianBookings(db, owner.technicianProfileId, data);
	});

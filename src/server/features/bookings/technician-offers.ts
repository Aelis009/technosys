import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

async function technicianContext() {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
	const owner = await requireApprovedActiveTechnician();
	const { db } = await import("../../../db/index.ts");
	return { owner, db };
}

export const getTechnicianBookingOffers = createServerFn({ method: "GET" }).handler(async () => {
	const { owner, db } = await technicianContext();
	const { readTechnicianBookingOffers } = await import("./technician-offers.server.ts");
	return readTechnicianBookingOffers(db, owner);
});

export const respondToBookingOffer = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator(z.strictObject({ requestId: z.guid().toLowerCase(), action: z.enum(["accept", "decline"]) }))
	.handler(async ({ data }) => {
		const { db, owner } = await technicianContext();
		const { actOnTechnicianBookingOffer } = await import("./technician-offers.server.ts");
		return actOnTechnicianBookingOffer(db, owner, data.requestId, data.action);
	});

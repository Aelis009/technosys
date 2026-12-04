import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

export const customerPinSchema = z.object({
	lat: z.number().min(-90).max(90),
	lon: z.number().min(-180).max(180),
}).strict();

export const reverseGeocodeCustomerPin = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((input: unknown) => customerPinSchema.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireAuthenticatedUser, AuthorizationError } = await import("../../auth/session.ts");
		const user = await requireAuthenticatedUser();
		if (!user.roles.includes("customer") || user.roles.includes("admin") || user.roles.includes("technician")) throw new AuthorizationError();
		const { db } = await import("../../../db/index.ts");
		const { reserveCustomerGeocode } = await import("./address-lookup.server.ts");
		if (!await reserveCustomerGeocode(db, user.id)) return { status: "unavailable" as const };
		const { getServerEnv } = await import("../../env.ts");
		const { lookupAddress } = await import("../technician/addressLookup.ts");
		return lookupAddress(getServerEnv().REVERSE_GEOCODER_URL, data);
	});

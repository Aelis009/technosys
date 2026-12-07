import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { technicianBasicDetailsSchema } from "./profileModel.ts";

async function ownProfile() {
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("technician");
	const { db } = await import("../../../db/index.ts");
	const { technicianProfiles } = await import("../../../db/schema.ts");
	const { eq } = await import("drizzle-orm");
	const [profile] = await db.select({ id: technicianProfiles.id })
		.from(technicianProfiles).where(eq(technicianProfiles.userId, user.id)).limit(1);
	if (!profile) throw new AuthorizationError();
	return { user, profile };
}

export const getOwnTechnicianProfile = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { user, profile } = await ownProfile();
	const { readProfile } = await import("./profile-page.server.ts");
	return readProfile({ user, profile });
});

export const saveOwnTechnicianProfile = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => technicianBasicDetailsSchema.parse(raw))
	.handler(async ({ data }) => {
		const { requireTechnicianWritable } = await import("../../auth/guards.ts");
		await requireTechnicianWritable();
		const { user, profile } = await ownProfile();
		const { db } = await import("../../../db/index.ts");
		const { users, technicianProfiles, addresses } = await import("../../../db/schema.ts");
		const { and, eq } = await import("drizzle-orm");
		const { AuthorizationError } = await import("../../auth/session.ts");
		await db.transaction(async (tx) => {
			const now = new Date();
			// Serialize creation of a missing default address for this owner.
			await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for("update");
			const [locked] = await tx.select({ activeStatus: technicianProfiles.activeStatus, archivedAt: technicianProfiles.archivedAt }).from(technicianProfiles).where(eq(technicianProfiles.id, profile.id)).for("update");
			if (!locked || locked.archivedAt || locked.activeStatus === "suspended") throw new AuthorizationError();
			await tx.update(users).set({ name: data.name, updatedAt: now }).where(eq(users.id, user.id));
			await tx.update(technicianProfiles).set({
				gender: data.gender || null, dateOfBirth: data.dateOfBirth || null, updatedAt: now,
			}).where(and(eq(technicianProfiles.id, profile.id), eq(technicianProfiles.userId, user.id)));
			const [existing] = await tx.select().from(addresses)
				.where(and(eq(addresses.userId, user.id), eq(addresses.isDefault, true))).limit(1);
			const address = { addressLine: data.addressLine, area: data.area, city: data.city, state: data.state, pincode: data.pincode };
			const coordinates = data.pin === undefined ? undefined : {
				latitude: data.pin ? data.pin.lat.toFixed(7) : null,
				longitude: data.pin ? data.pin.lon.toFixed(7) : null,
			};
			if (existing) {
				const changed = Object.entries(address).some(([key, value]) => existing[key as keyof typeof address] !== value);
				await tx.update(addresses).set({
					...address, updatedAt: now,
					...(changed ? { latitude: null, longitude: null, houseNumber: null, street: null } : {}),
					...coordinates,
				}).where(and(eq(addresses.id, existing.id), eq(addresses.userId, user.id)));
			} else {
				await tx.insert(addresses).values({ ...address, ...coordinates, userId: user.id, label: "Home", isDefault: true });
			}
		});
		return { success: true as const };
	});

export const getOwnTechnicianCategories = createServerFn({
	method: "GET",
}).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireApprovedActiveTechnician } = await import(
		"../../auth/guards.ts"
	);
	const user = await requireApprovedActiveTechnician();
	const { readCategories } = await import("./profile-page.server.ts");
	return readCategories(user.technicianProfileId);
});

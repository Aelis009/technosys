import { createServerFn } from "@tanstack/react-start";

export const getOwnTechnicianCategories = createServerFn({
	method: "GET",
}).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireApprovedActiveTechnician } = await import(
		"../../auth/guards.ts"
	);
	const user = await requireApprovedActiveTechnician();
	const { db } = await import("../../../db/index.ts");
	const { serviceCategories, technicianServiceCategories } = await import(
		"../../../db/schema.ts"
	);
	const { eq } = await import("drizzle-orm");
	const rows = await db
		.select({ name: serviceCategories.name })
		.from(technicianServiceCategories)
		.innerJoin(
			serviceCategories,
			eq(serviceCategories.id, technicianServiceCategories.categoryId),
		)
		.where(
			eq(technicianServiceCategories.technicianId, user.technicianProfileId),
		)
		.orderBy(serviceCategories.name);
	return rows.map(({ name }) => name);
});

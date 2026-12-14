import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	serviceCategories,
	subServiceCategories,
	technicianProfiles,
	technicianServiceCategories,
	technicianSubcategoryServices,
} from "../../../db/schema.ts";
import type { saveSubcategoryServiceSchema } from "./subcategory-services-model.ts";

type Database = Omit<typeof db, "$client">;
const categories = serviceCategories;
const subcategories = subServiceCategories;
const grants = technicianServiceCategories;
const services = technicianSubcategoryServices;

export function listTechnicianSubcategoryServices(database: Database, technicianId: string) {
	return database.select({
		id: subcategories.id,
		name: subcategories.name,
		imageUrl: subcategories.imageUrl,
		categoryName: categories.name,
		description: subcategories.description,
		serviceChargePaise: subcategories.serviceChargePaise,
		coinsRequired: subcategories.coinsRequired,
		isEnabled: services.isEnabled,
	})
		.from(grants)
		.innerJoin(categories, eq(categories.id, grants.categoryId))
		.innerJoin(subcategories, eq(subcategories.categoryId, categories.id))
		.leftJoin(services, and(eq(services.subcategoryId, subcategories.id), eq(services.technicianId, grants.technicianId)))
		.where(and(
			eq(grants.technicianId, technicianId),
			eq(grants.isEnabled, true),
			eq(categories.isActive, true),
			eq(subcategories.isActive, true),
		))
		.orderBy(categories.name, subcategories.name, subcategories.id);
}

export async function saveTechnicianSubcategoryService(
	database: Database,
	ownerId: string,
	input: z.output<typeof saveSubcategoryServiceSchema>,
) {
	return database.transaction(async (tx) => {
		const [profile] = await tx.select({
			id: technicianProfiles.id,
			archivedAt: technicianProfiles.archivedAt,
			verificationStatus: technicianProfiles.verificationStatus,
			activeStatus: technicianProfiles.activeStatus,
		}).from(technicianProfiles).where(eq(technicianProfiles.userId, ownerId)).for("update");
		if (!profile || profile.archivedAt || profile.verificationStatus !== "approved" || profile.activeStatus !== "active") {
			return { success: false as const };
		}

		const [allowed] = await tx.select({ id: subcategories.id })
			.from(grants)
			.innerJoin(categories, eq(categories.id, grants.categoryId))
			.innerJoin(subcategories, eq(subcategories.categoryId, categories.id))
			.where(and(
				eq(grants.technicianId, profile.id),
				eq(grants.isEnabled, true),
				eq(categories.isActive, true),
				eq(subcategories.isActive, true),
				eq(subcategories.id, input.subcategoryId),
			))
			.for("share");
		if (!allowed) return { success: false as const };

		await tx.insert(services).values({
			isEnabled: input.isEnabled,
			technicianId: profile.id,
			subcategoryId: allowed.id,
		}).onConflictDoUpdate({
			target: [services.technicianId, services.subcategoryId],
			set: { isEnabled: input.isEnabled, updatedAt: new Date() },
		});
		return { success: true as const };
	});
}

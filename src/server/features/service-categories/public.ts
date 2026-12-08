import { createServerFn } from "@tanstack/react-start";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

export interface PublicServiceCategory {
	id: string;
	name: string;
	description: string | null;
	imageUrl: string | null;
}

export type PublicServiceCategoriesResult =
	| { ok: true; categories: PublicServiceCategory[] }
	| { ok: false };

export const getPublicServiceCategories = createServerFn({
	method: "GET",
}).handler(async (): Promise<PublicServiceCategoriesResult> => {
	try {
		const { db } = await import("../../../db/index.ts");
		const { serviceCategories } = await import("../../../db/schema.ts");
		const { measure } = await import("../../performance.server.ts");
		const categories = await measure("catalog.query", () =>
			db
				.select({
					id: serviceCategories.id,
					name: serviceCategories.name,
					description: serviceCategories.description,
					imageUrl: serviceCategories.imageUrl,
				})
				.from(serviceCategories)
				.where(eq(serviceCategories.isActive, true))
				.orderBy(asc(serviceCategories.name), asc(serviceCategories.id)),
		);
		return { ok: true, categories };
	} catch {
		console.error("Unable to load public service categories.");
		return { ok: false };
	}
});

export interface PublicSubservice extends PublicServiceCategory {
	serviceChargePaise: number | null;
}

export const getPublicSubservices = createServerFn({ method: "GET" })
	.validator(z.guid().toLowerCase())
	.handler(async ({ data }): Promise<{ ok: true; services: PublicSubservice[] } | { ok: false }> => {
		try {
			const { db } = await import("../../../db/index.ts");
			const { serviceCategories: category, subServiceCategories: service } = await import("../../../db/schema.ts");
			const services = await db.select({
				id: service.id, name: service.name, description: service.description,
				imageUrl: service.imageUrl, serviceChargePaise: service.serviceChargePaise,
			}).from(service)
				.innerJoin(category, eq(category.id, service.categoryId))
				.where(and(eq(service.categoryId, data), eq(category.isActive, true), eq(service.isActive, true)))
				.orderBy(asc(service.name), asc(service.id));
			return { ok: true, services };
		} catch {
			return { ok: false };
		}
	});

import { liveQuery } from "#/features/live/live-query";
import { getPublicServiceCategories, getPublicSubservices } from "#/server/features/service-categories/public";

export const serviceCategoriesQuery = liveQuery(null, ["catalog"], ["catalog"], async ({ signal }) => {
	const result = await getPublicServiceCategories({ signal });
	if (!result.ok) throw new Error("Couldn’t load service categories.");
	return result;
});

export function subservicesQuery(categoryId: string) {
	return liveQuery(null, ["catalog", categoryId], ["catalog"], async ({ signal }) => {
		const result = await getPublicSubservices({ data: categoryId, signal });
		if (!result.ok) throw new Error("Couldn’t load services.");
		return result;
	});
}

import { createFileRoute, redirect } from "@tanstack/react-router";
import { parseCategorySearch } from "#/server/features/service-categories/admin-model";

export const Route = createFileRoute("/admin/categories_/subcategories")({
	validateSearch: (search) => parseCategorySearch(search, "sub"),
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/admin/categories", search: { ...search, tab: "sub" }, replace: true });
	},
});

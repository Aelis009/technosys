import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { adminCategoriesQuery } from "#/features/admin/admin-queries";
import { CategoryAdminPage } from "#/features/admin/categories/CategoryAdminPage";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { parseCategorySearch } from "#/server/features/service-categories/admin-model";

export const Route = createFileRoute("/admin/categories_/subcategories")({
	validateSearch: (search) => parseCategorySearch(search, "sub"),
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		const result = await context.queryClient.fetchQuery(adminCategoriesQuery(accountScope(context.auth) ?? "signed-out", "sub", deps))
			.catch(() => ({ status: "unavailable" as const }));
		if (result.status === "guest") throw redirect({ to: "/technician/login" });
		if (
			result.status === "admin" &&
			result.list &&
			result.list.page !== (deps.page ?? 1)
		) {
			throw redirect({
				to: "/admin/categories/subcategories",
				search: {
					...deps,
					page: result.list.page > 1 ? result.list.page : undefined,
				},
				replace: true,
			});
		}
		return result;
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	component: SubcategoriesRoute,
});

function SubcategoriesRoute() {
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const { data: result = initial, refetch } = useQuery({
		...adminCategoriesQuery(scope ?? "signed-out", "sub", search),
		initialData: initial.status !== "unavailable" ? initial : undefined,
		enabled: Boolean(scope && initial.status === "admin"),
	});
	const navigate = Route.useNavigate();
	return (
		<CategoryAdminPage
			kind="sub"
			result={result}
			search={search}
			onSearch={(search) => void navigate({ search })}
			refresh={() => refetch({ throwOnError: true })}
		/>
	);
}

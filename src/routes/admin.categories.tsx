import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { adminCategoriesQuery } from "#/features/admin/admin-queries";
import { CategoryAdminPage } from "#/features/admin/categories/CategoryAdminPage";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { type CategorySearch, parseCategorySearch } from "#/server/features/service-categories/admin-model";

export const Route = createFileRoute("/admin/categories")({
	validateSearch: (search): CategorySearch & { tab?: "sub" } => {
		const tab = search.tab === "sub" ? "sub" as const : undefined;
		return { ...parseCategorySearch(search, tab ?? "main"), tab };
	},
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		const { tab, ...search } = deps;
		const result = await context.queryClient.fetchQuery(adminCategoriesQuery(accountScope(context.auth) ?? "signed-out", tab ?? "main", search))
			.catch(() => ({ status: "unavailable" as const }));
		if (result.status === "guest") throw redirect({ to: "/technician/login" });
		if (
			result.status === "admin" &&
			result.list &&
			result.list.page !== (deps.page ?? 1)
		) {
			throw redirect({
				to: "/admin/categories",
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
	component: MainCategoriesRoute,
});

function MainCategoriesRoute() {
	const initial = Route.useLoaderData();
	const { tab, ...search } = Route.useSearch();
	const kind = tab ?? "main";
	const scope = useAccountScope();
	const { data: result = initial, refetch } = useQuery({
		...adminCategoriesQuery(scope ?? "signed-out", kind, search),
		initialData: initial.status !== "unavailable" ? initial : undefined,
		enabled: Boolean(scope && initial.status === "admin"),
	});
	const navigate = Route.useNavigate();
	return (
		<CategoryAdminPage
			key={kind}
			kind={kind}
			result={result}
			search={search}
			onSearch={(search) => void navigate({ search: { ...search, tab } })}
			refresh={() => refetch({ throwOnError: true })}
		/>
	);
}

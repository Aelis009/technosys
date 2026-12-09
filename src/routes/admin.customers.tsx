import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { adminCustomersQuery } from "#/features/admin/admin-queries";
import { CustomerAdminPage } from "#/features/admin/customers/CustomerAdminPage";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { parseCustomerSearch } from "#/server/features/customer/admin-model";

export const Route = createFileRoute("/admin/customers")({
	validateSearch: parseCustomerSearch,
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		const result = await context.queryClient.fetchQuery(adminCustomersQuery(accountScope(context.auth) ?? "signed-out", deps))
			.catch(() => ({ status: "unavailable" as const }));
		if (result.status === "guest") throw redirect({ to: "/technician/login" });
		if (
			result.status === "admin" &&
			result.list &&
			result.list.page !== (deps.page ?? 1)
		) {
			throw redirect({
				to: "/admin/customers",
				search: {
					...deps,
					page: result.list.page > 1 ? result.list.page : undefined,
				},
				replace: true,
			});
		}
		return result;
	},
	headers: () => ({
		"Cache-Control": "private, no-store",
		"Referrer-Policy": "no-referrer",
	}),
	component: CustomersRoute,
});

function CustomersRoute() {
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const { data: result = initial } = useQuery({
		...adminCustomersQuery(scope ?? "signed-out", search),
		initialData: initial.status !== "unavailable" ? initial : undefined,
		enabled: Boolean(scope && initial.status === "admin"),
	});
	const navigate = Route.useNavigate();
	return (
		<CustomerAdminPage
			result={result}
			search={search}
			onSearch={(search) => void navigate({ search })}
		/>
	);
}

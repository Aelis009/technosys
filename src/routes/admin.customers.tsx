import { createFileRoute, redirect } from "@tanstack/react-router";
import { CustomerAdminPage } from "#/features/admin/customers/CustomerAdminPage";
import { getAdminCustomers } from "#/server/features/customer/admin-list";
import { parseCustomerSearch } from "#/server/features/customer/admin-model";

export const Route = createFileRoute("/admin/customers")({
	validateSearch: parseCustomerSearch,
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const result = await getAdminCustomers({ data: { ...deps } });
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
	const result = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<CustomerAdminPage
			result={result}
			search={search}
			onSearch={(search) => void navigate({ search })}
		/>
	);
}

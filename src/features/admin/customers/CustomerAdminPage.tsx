import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import { FormField, SelectInput, TextInput } from "#/components/ui/FormField";
import { Pagination } from "#/components/ui/Pagination";
import { StatusBadge } from "#/components/ui/StatusBadge";
import type { getAdminCustomers } from "#/server/features/customer/admin-list";
import {
	type CustomerList,
	type CustomerSearch,
	customerPageSize,
	maxCustomerSearchLength,
	parseCustomerSearch,
} from "#/server/features/customer/admin-model";

interface CustomerAdminPageProps {
	result: Awaited<ReturnType<typeof getAdminCustomers>>;
	search: CustomerSearch;
	onSearch: (search: CustomerSearch) => void;
}

const cell = "px-4 py-3 align-top";
const registeredDate = new Intl.DateTimeFormat("en-IN", {
	dateStyle: "medium",
	timeZone: "Asia/Kolkata",
});

export function CustomerAdminPage({
	result,
	search,
	onSearch,
}: CustomerAdminPageProps) {
	if (result.status !== "admin") {
		return (
			<PublicLayout>
				<p role="alert">
					{result.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);
	}

	const list = result.list;
	return (
		<AdminLayout
			user={result.user}
			pageTitle="Customers"
			pageDescription="View registered customers and their profile completeness."
		>
			{list ? (
				<>
					<dl
						aria-label="Customer summary"
						className="grid grid-cols-3 gap-2 sm:gap-4"
					>
						{(
							[
								["Total Customers", list.counts.total],
								["Complete Profiles", list.counts.complete],
								["Incomplete Profiles", list.counts.incomplete],
							] as const
						).map(([label, value]) => (
							<div
								key={label}
								className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
							>
								<dt className="text-sm font-medium text-slate-600">{label}</dt>
								<dd className="mt-1 text-xl font-semibold text-slate-900 sm:text-2xl">
									{value.toLocaleString("en-IN")}
								</dd>
							</div>
						))}
					</dl>
					<p className="text-sm text-slate-600">
						A profile is complete when it has a name, verified mobile and
						invoice email, and at least one saved address with a street or
						address line, a city, and a valid six-digit PIN. Profile status
						does not affect login.
					</p>
					<section
						aria-label="Customer list"
						className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
					>
						<CustomerFilters
							key={JSON.stringify([search.q, search.status])}
							search={search}
							onSearch={onSearch}
						/>
						<CustomerTable rows={list.rows} />
						<Pagination
							page={list.page}
							totalItems={list.totalItems}
							pageSize={customerPageSize}
							onPageChange={(page) =>
								onSearch({ ...search, page: page > 1 ? page : undefined })
							}
						/>
					</section>
				</>
			) : (
				<p role="alert" className="text-sm text-rose-700">
					Unable to load customers. Refresh the page to try again.
				</p>
			)}
		</AdminLayout>
	);
}

function CustomerFilters({
	search,
	onSearch,
}: Pick<CustomerAdminPageProps, "search" | "onSearch">) {
	return (
		<form
			className="flex flex-wrap items-end gap-3"
			onSubmit={(event) => {
				event.preventDefault();
				onSearch(
					parseCustomerSearch(
						Object.fromEntries(new FormData(event.currentTarget)),
					),
				);
			}}
		>
			<FormField
				id="customer-search"
				label="Search"
				className="min-w-52 flex-1"
			>
				<TextInput
					id="customer-search"
					name="q"
					type="search"
					defaultValue={search.q}
					maxLength={maxCustomerSearchLength}
					placeholder="Name, email, mobile, or address"
				/>
			</FormField>
			<FormField id="customer-status" label="Profile status">
				<SelectInput
					id="customer-status"
					name="status"
					defaultValue={search.status ?? "all"}
				>
					<option value="all">All statuses</option>
					<option value="complete">Complete</option>
					<option value="incomplete">Incomplete</option>
				</SelectInput>
			</FormField>
			<Button type="submit">Apply</Button>
			{(search.q || search.status) && (
				<Button variant="ghost" onClick={() => onSearch({})}>
					Clear
				</Button>
			)}
		</form>
	);
}

export function CustomerTable({ rows }: { rows: CustomerList["rows"] }) {
	if (!rows.length)
		return (
			<p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-600">
				No customers found.
			</p>
		);
	return (
		<div className="overflow-x-auto rounded-xl border border-slate-200">
			<table className="w-full text-left text-sm text-slate-700">
				<thead className="bg-slate-50 text-slate-800">
					<tr>
						{["Customer", "Contact", "Address", "Status", "Registered"].map(
							(label) => (
								<th
									key={label}
									scope="col"
									className={`${cell} whitespace-nowrap font-semibold`}
								>
									{label}
								</th>
							),
						)}
					</tr>
				</thead>
				<tbody className="divide-y divide-slate-200">
					{rows.map((row) => (
						<tr key={row.id}>
							<th scope="row" className={`${cell} font-medium text-slate-900`}>
								{row.name ?? "Name not provided"}
							</th>
							<td className={`${cell} break-all`}>
								{row.mobile && <div>{row.mobile}</div>}
								{row.email && <div>{row.email}</div>}
								{!row.mobile && !row.email && "Not provided"}
							</td>
							<td className={`${cell} min-w-40 max-w-80 break-words`}>
								{row.address ?? "No saved address"}
							</td>
							<td className={cell}>
								<StatusBadge
									status={row.isComplete ? "approved" : "pending"}
									label={row.isComplete ? "Complete" : "Incomplete"}
								/>
							</td>
							<td className={`${cell} whitespace-nowrap`}>
								<time dateTime={row.registeredAt}>
									{registeredDate.format(new Date(row.registeredAt))}
								</time>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

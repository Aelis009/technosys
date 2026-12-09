import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Pagination } from "#/components/ui/Pagination";
import { getRouteEntry } from "#/server/auth/state";
import { adminTechniciansQuery } from "#/features/admin/admin-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { formatIndiaDate } from "#/lib/india-date";
import { listSchema } from "#/server/features/admin/technicians";

export const Route = createFileRoute("/admin/technicians")({
	validateSearch: (search) => listSchema.parse(search),
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, cause }) => {
		const scope = accountScope(context.auth);
		return cause !== "stay" && scope && context.entry.status === "authenticated" && context.entry.user.roles.includes("admin")
			? context.queryClient.fetchQuery(adminTechniciansQuery(scope, deps)).catch(() => null)
			: null;
	},
	component: TechnicianRequests,
});

function TechnicianRequests() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const navigate = Route.useNavigate();
	const [draft, setDraft] = useState<{ value: string } | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const allowed = entry.status === "authenticated" && entry.user.roles.includes("admin");
	const { data, isError } = useQuery({
		...adminTechniciansQuery(scope ?? "signed-out", search),
		initialData: initial ?? undefined,
		placeholderData: keepPreviousData,
		enabled: Boolean(scope && allowed),
	});

	function filter(changes: Partial<typeof search>, editing = draft, replace = false) {
		clearTimeout(timer.current);
		const next = listSchema.parse({ ...search, search: editing?.value ?? search.search, ...changes, page: 1 });
		void navigate({ search: next, replace, resetScroll: false }).finally(() => {
			setDraft((current) => current === editing && current?.value === next.search ? null : current);
		});
	}

	if (!allowed)
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);
	const query = new URLSearchParams({
		search: search.search,
		status: search.status,
		category: search.category,
		page: String(data?.page ?? search.page),
	}).toString();

	return (
		<AdminLayout user={entry.user} pageTitle="Technician requests">
			<a href="/admin/technicians/service-requests" className="mb-4 inline-block font-semibold text-brand-700 underline">Service Requests →</a>
			<p className="mb-5 text-slate-600">
				Review technician applications and verification status.
			</p>
			<form
				role="search"
				className="mb-5 grid gap-3 sm:grid-cols-[minmax(0,20rem)_minmax(0,12rem)_minmax(0,15rem)]"
				onSubmit={(event) => {
					event.preventDefault();
					if (draft) filter({}, draft, true);
				}}
			>
				<input
					name="search"
					type="search"
					value={draft?.value ?? search.search}
					maxLength={100}
					onBlur={() => {
						if (draft?.value.trim() === search.search) setDraft(null);
					}}
					onChange={(event) => {
						const editing = { value: event.currentTarget.value };
						setDraft(editing);
						clearTimeout(timer.current);
						timer.current = setTimeout(() => filter({}, editing, true), 250);
					}}
					placeholder="Search name, email or phone"
					aria-label="Search name, email or phone"
					className="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2"
				/>
				<select
					name="category"
					value={search.category}
					onChange={(event) => filter({ category: event.currentTarget.value })}
					aria-label="Category"
					className="rounded-lg border border-slate-300 bg-white px-3 py-2"
				>
					<option value="">All categories</option>
					{data?.categories.map((category) => (
						<option key={category.id} value={category.id}>
							{category.name}
						</option>
					))}
				</select>
				<select
					name="status"
					value={search.status}
					onChange={(event) => filter({ status: listSchema.shape.status.parse(event.currentTarget.value) })}
					aria-label="Status"
					className="rounded-lg border border-slate-300 bg-white px-3 py-2"
				>
					<option value="pending">Pending</option>
					<option value="changes">Pending profile changes</option>
					<option value="approved">Approved</option>
					<option value="rejected">Rejected</option>
					<option value="all">All statuses</option>
					<option value="archived">Archived</option>
				</select>
			</form>
			{isError && <p role="alert" className="mb-4 text-sm text-rose-700">Couldn’t load technician requests. Try changing the filters or refreshing the page.</p>}
			{!data && !isError && <p role="status" className="text-sm text-slate-600">Loading technician requests…</p>}
			{data && <><div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
				<table className="w-full min-w-[760px] text-left text-sm">
					<thead className="bg-slate-50 text-slate-600">
						<tr>
							{[
								"Technician",
								"Contact",
								"Category",
								"Status",
								"Applied",
								"",
							].map((heading) => (
								<th key={heading} className="px-4 py-3">
									{heading}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{data.rows.map((row) => (
							<tr key={row.id} className="border-t border-slate-100">
								<td className="px-4 py-3">
									<div className="flex items-center gap-3">
										{row.hasPhoto ? (
											<img
												src={`/api/technician/profile-photo/${row.id}`}
												alt=""
												className="h-10 w-10 rounded-full object-cover"
											/>
										) : (
											<span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 font-bold text-brand-700">
												{(row.name || "?").slice(0, 1).toUpperCase()}
											</span>
										)}
										<span className="font-semibold">
											{row.name || "Unnamed"}
										</span>
									</div>
								</td>
								<td className="px-4 py-3">
									{row.email || "—"}
									<br />
									{row.mobile || "—"}
								</td>
								<td className="px-4 py-3">
									{row.categories.join(", ") || "—"}
								</td>
								<td className="px-4 py-3 capitalize">{row.status} · {row.activeStatus}</td>
								<td className="px-4 py-3">
									{formatIndiaDate(row.createdAt)}
								</td>
								<td className="px-4 py-3">
									<a
										className="font-semibold text-brand-700 underline"
										href={`/admin/technicians/${row.id}?${query}`}
									>
										View
									</a>
								</td>
							</tr>
						))}
					</tbody>
				</table>
				{data.rows.length === 0 && (
					<p className="p-6 text-slate-600">No technician requests found.</p>
				)}
			</div>
			<Pagination
				page={data.page}
				totalItems={data.total}
				pageSize={20}
				onPageChange={(page) => {
					if (draft && draft.value.trim() !== search.search) filter({}, draft, true);
					else void navigate({ search: { ...search, page }, resetScroll: false });
				}}
			/>
			</>}
		</AdminLayout>
	);
}

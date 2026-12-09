import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { getRouteEntry } from "#/server/auth/state";
import { adminServiceRequestsQuery } from "#/features/admin/admin-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { formatIndiaDate } from "#/lib/india-date";

const searchSchema = z.object({ status: z.enum(["all", "pending", "approved", "rejected"]).catch("pending") });
export const Route = createFileRoute("/admin/technicians_/service-requests")({
	validateSearch: (search) => searchSchema.parse(search),
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		const scope = accountScope(context.auth);
		return scope && context.entry.status === "authenticated" && context.entry.user.roles.includes("admin")
			? context.queryClient.fetchQuery(adminServiceRequestsQuery(scope, deps.status))
			: null;
	},
	component: ServiceQueue,
});
function ServiceQueue() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const { status } = Route.useSearch();
	const scope = useAccountScope();
	const { data } = useQuery({
		...adminServiceRequestsQuery(scope ?? "signed-out", status),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("admin")),
	});
	if (entry.status !== "authenticated" || !entry.user.roles.includes("admin") || !data) return <PublicLayout><p role="alert">Service requests are unavailable.</p></PublicLayout>;
	return <AdminLayout user={entry.user} pageTitle="Service Requests">
		<a className="font-semibold text-brand-700 underline" href="/admin/technicians">← Technician applications</a>
		<p className="my-4">{data.pending} pending service {data.pending === 1 ? "request" : "requests"}</p>
		<form className="mb-4"><label className="text-sm font-medium">Status <select name="status" defaultValue={status} className="rounded-lg border border-slate-300 bg-white p-2"><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All</option></select></label> <button className="rounded-lg bg-slate-900 px-3 py-2 text-white" type="submit">Filter</button></form>
		{data.rows.length ? <ul className="space-y-3">{data.rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"><div><p className="font-semibold">{row.technician || "Unnamed"} · {row.category}</p><p className="text-sm capitalize text-slate-600">{row.status} · {formatIndiaDate(row.createdAt)}</p></div><a className="font-semibold text-brand-700 underline" href={`/admin/technicians/${row.technicianId}#service-request-${row.id}`}>Review</a></li>)}</ul> : <p>No requests found.</p>}
	</AdminLayout>;
}

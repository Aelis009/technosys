import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Flag, MessageSquare, Star } from "lucide-react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
import { adminFeedbackQuery } from "#/features/admin/admin-queries";
import { RatingStars } from "#/features/bookings/RatingStars";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { formatIndiaDate } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";
import { adminFeedbackSearch } from "#/server/features/admin/booking-feedback";
import { technicianFeedbackPageSize } from "#/server/features/bookings/technician-bookings-model";

export const Route = createFileRoute("/admin/feedback")({
	validateSearch: adminFeedbackSearch,
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		const { entry } = context;
		const scope = accountScope(context.auth);
		if (!scope || entry.status !== "authenticated" || !entry.user.roles.includes("admin")) return null;
		const result = await context.queryClient.fetchQuery(adminFeedbackQuery(scope, deps)).catch(() => null);
		const lastPage = Math.max(1, Math.ceil((result?.total ?? 0) / technicianFeedbackPageSize));
		if (result && (deps.page ?? 1) > lastPage) {
			throw redirect({ to: "/admin/feedback", search: { ...deps, page: lastPage > 1 ? lastPage : undefined }, replace: true });
		}
		return result;
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	component: AdminFeedbackPage,
});

function AdminFeedbackPage() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const scope = useAccountScope();
	const allowed = entry.status === "authenticated" && entry.user.roles.includes("admin");
	const { data, isError, isFetching, refetch } = useQuery({
		...adminFeedbackQuery(scope ?? "signed-out", search),
		initialData: allowed ? initial ?? undefined : undefined,
		enabled: Boolean(scope && allowed),
	});
	if (!allowed) return <PublicLayout><p role="alert">You do not have permission to view feedback.</p></PublicLayout>;

	const complaints = search.tab === "complaints";
	const label = complaints ? "Complaints" : "Feedback";
	return (
		<AdminLayout user={entry.user} pageTitle="Feedback & Complaints"
			pageDescription="Read booking ratings and private service complaints from customers.">
			<nav aria-label="Feedback views" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
				{([{ label: "Feedback", icon: Star, tab: undefined }, { label: "Complaints", icon: Flag, tab: "complaints" }] as const).map((view) => (
					<Link key={view.label} to="/admin/feedback" search={{ tab: view.tab }}
						aria-current={search.tab === view.tab ? "page" : false}
						className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${search.tab === view.tab ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"}`}>
						<view.icon aria-hidden="true" className="size-4" />{view.label}
					</Link>
				))}
			</nav>
			{!data && (isError ? <div className="flex items-center gap-3 rounded-xl bg-rose-50 p-4 text-rose-800">
				<p role="alert">{label} couldn’t be loaded.</p>
				<Button size="sm" variant="outline" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>
			</div> : <p role="status" className="text-sm text-slate-600">Loading {label.toLowerCase()}…</p>)}
			{data && <section aria-label={label} className="space-y-4">
				<h2 className="flex items-center gap-2 font-semibold text-slate-900">
					<MessageSquare aria-hidden="true" className="size-4 text-brand-600" />
					{label} <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm text-slate-700">{data.total}</span>
				</h2>
				{data.rows.length ? <ul className="grid gap-4 xl:grid-cols-2">
					{data.rows.map((row) => <li key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
						<div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
							{row.rating === null ? <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800">Service complaint</span>
								: <RatingStars rating={row.rating} />}
							<time dateTime={row.createdAt.toISOString()} className="text-xs text-slate-600">{formatIndiaDate(row.createdAt)}</time>
						</div>
						<dl className="mt-3 space-y-1 text-sm text-slate-700">
							<div><dt className="inline font-semibold">Service: </dt><dd className="inline wrap-anywhere">{row.service}</dd></div>
							<div><dt className="inline font-semibold">Customer: </dt><dd className="inline wrap-anywhere">{row.customer?.trim() || "Customer"}</dd></div>
							<div><dt className="inline font-semibold">Technician: </dt><dd className="inline wrap-anywhere">{row.technician?.trim() || "Unavailable"}</dd></div>
							<div><dt className="inline font-semibold">Booking date: </dt><dd className="inline">{formatIndiaDate(new Date(`${row.date}T00:00:00Z`))}</dd></div>
						</dl>
						{row.message && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-wrap wrap-anywhere text-slate-700">{row.message}</p>}
					</li>)}
				</ul> : <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
					{complaints ? "No service complaints have been submitted." : "No booking feedback has been submitted."}
				</p>}
				{data.total > technicianFeedbackPageSize && <Pagination page={search.page ?? 1} totalItems={data.total} pageSize={technicianFeedbackPageSize}
					onPageChange={(page) => void navigate({ search: { ...search, page: page > 1 ? page : undefined } })} />}
			</section>}
		</AdminLayout>
	);
}

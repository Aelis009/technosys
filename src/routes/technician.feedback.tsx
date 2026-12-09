import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { CalendarDays, ClipboardList, MessageSquare, Star, UserRound } from "lucide-react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
import { RatingStars, ratingValues } from "#/features/bookings/RatingStars";
import { technicianFeedbackQuery } from "#/features/bookings/booking-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { formatIndiaDate } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";
import { technicianFeedbackPageSize, technicianFeedbackSearch } from "#/server/features/bookings/technician-bookings-model";

export const Route = createFileRoute("/technician/feedback")({
	validateSearch: technicianFeedbackSearch,
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (entry.status === "authenticated" && entry.user.roles.includes("technician") && !entry.eligible) {
			throw redirect({ to: "/technician/status" });
		}
		return { entry };
	},
	loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
	loader: ({ context: { entry, auth, queryClient }, deps: { page } }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.eligible && entry.user.roles.includes("technician")
			? queryClient.fetchQuery(technicianFeedbackQuery(scope, page)).catch(() => null)
			: null;
	},
	component: TechnicianFeedbackPage,
});

const distributionColors = ["bg-red-500", "bg-orange-500", "bg-amber-500", "bg-blue-500", "bg-emerald-500"];

function TechnicianFeedbackPage() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const { page = 1 } = Route.useSearch();
	const navigate = Route.useNavigate();
	const scope = useAccountScope();
	const allowed = entry.status === "authenticated" && entry.eligible && entry.user.roles.includes("technician");
	const { data, isError, isFetching, refetch } = useQuery({
		...technicianFeedbackQuery(scope ?? "signed-out", page),
		enabled: Boolean(scope && allowed),
		initialData: initial ?? undefined,
	});
	if (!allowed) {
		return <PublicLayout><p role="alert">Feedback is only available to approved, active technicians.</p></PublicLayout>;
	}
	const average = data?.total
		? (data.distribution.reduce((sum, row) => sum + row.rating * row.total, 0) / data.total).toFixed(1) : "—";
	const fiveStars = data?.distribution.find(({ rating }) => rating === 5)?.total ?? 0;

	return (
		<TechnicianLayout user={{
			...entry.user, technicianStatus: entry.profile,
			profileImageUrl: entry.profile?.hasPhoto ? `/api/technician/profile-photo/${entry.profile.id}` : null,
		}} pageTitle="My Feedback" pageDescription="Ratings and comments from customers who booked your services.">
			{!data && (isError ? <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">
				<p role="alert">Feedback couldn’t be loaded.</p>
				<Button variant="outline" size="sm" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>
			</div> : <p role="status" className="text-sm text-slate-600">Loading feedback…</p>)}
			{data && <>
				<dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
					<div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4">
						<dt className="text-sm font-semibold text-slate-700">Total feedback</dt>
						<dd className="mt-2 flex items-center gap-2 text-2xl font-bold text-blue-800">{data.total}<MessageSquare aria-hidden="true" className="size-5" /></dd>
					</div>
					<div className="rounded-xl border border-amber-100 bg-amber-50/70 p-4">
						<dt className="text-sm font-semibold text-slate-700">Average rating</dt>
						<dd className="mt-2 flex items-center gap-2 text-2xl font-bold text-amber-800">{average}<Star aria-hidden="true" className="size-5 fill-amber-400" /></dd>
					</div>
					<div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-4">
						<dt className="text-sm font-semibold text-slate-700">5-star reviews</dt>
						<dd className="mt-2 flex items-center gap-2 text-2xl font-bold text-emerald-800">{fiveStars}<Star aria-hidden="true" className="size-5 fill-emerald-400" /></dd>
					</div>
					<div className="rounded-xl border border-violet-100 bg-violet-50/60 p-4">
						<dt className="mb-2 text-sm font-semibold text-slate-700">Rating distribution</dt>
						<dd>
							<ul className="space-y-1">
								{[...ratingValues].reverse().map((value) => {
									const count = data.distribution.find(({ rating }) => rating === value)?.total ?? 0;
									return <li key={value} className="grid grid-cols-[2rem_1fr_2rem] items-center gap-2 text-xs text-slate-700">
										<span>{value}★</span>
										<span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-200">
											<span className={`block h-full rounded-full ${distributionColors[value - 1]}`} style={{ width: `${data.total ? count / data.total * 100 : 0}%` }} />
										</span>
										<span className="text-right tabular-nums">{count}</span>
									</li>;
								})}
							</ul>
						</dd>
					</div>
				</dl>
				{data.rows.length ? (
					<ul aria-label="Customer feedback" className="my-5 grid gap-4 md:grid-cols-2">
						{data.rows.map((row) => (
							<li key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
								<div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
									<RatingStars rating={row.rating} />
									<time dateTime={row.reviewedAt.toISOString()} className="text-xs text-slate-600">{formatIndiaDate(row.reviewedAt)}</time>
								</div>
								<dl className="mt-3 space-y-1.5 text-sm text-slate-700">
									<div className="flex items-start gap-2"><UserRound aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><div><dt className="inline font-semibold">Customer: </dt><dd className="inline break-words">{row.customerName?.trim() || "Customer"}</dd></div></div>
									<div className="flex items-start gap-2"><ClipboardList aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><div><dt className="inline font-semibold">Service: </dt><dd className="inline break-words">{row.service}</dd></div></div>
									<div className="flex items-start gap-2"><CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><div><dt className="inline font-semibold">Booking date: </dt><dd className="inline">{formatIndiaDate(new Date(`${row.bookingDate}T00:00:00Z`))}</dd></div></div>
								</dl>
								{row.comment && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{row.comment}</p>}
							</li>
						))}
					</ul>
				) : (
					<div className="mt-5 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
						No feedback yet. Ratings will appear here after customers review their bookings.
					</div>
				)}
				{data.total > technicianFeedbackPageSize && (
					<Pagination page={data.page} totalItems={data.total} pageSize={technicianFeedbackPageSize}
						onPageChange={(next) => void navigate({ search: { page: next === 1 ? undefined : next } })} />
				)}
			</>}
		</TechnicianLayout>
	);
}

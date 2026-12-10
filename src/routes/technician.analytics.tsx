import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { BarChart3, CalendarDays, CircleCheck, CircleX, Coins, IndianRupee, Star, TrendingUp, Wallet } from "lucide-react";
import { useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { AnalyticsChart, AnalyticsRefreshFeedback, AnalyticsSection, AnalyticsStat, AnalyticsToday, AnalyticsToolbar, formatAnalyticsMoney } from "#/features/analytics/AnalyticsDashboard";
import { technicianAnalyticsQuery } from "#/features/analytics/technician-analytics-query";
import { useLiveAccount } from "#/features/live/account-query";
import { accountScope } from "#/features/live/live-query";
import { analyticsRangeInput, type AnalyticsRange } from "#/lib/analytics-range";
import { formatIndiaDate, formatIndiaDateTime } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";
import type { getTechnicianAnalytics } from "#/server/features/analytics/technician-analytics";

export const Route = createFileRoute("/technician/analytics")({
	validateSearch: (search) => {
		const parsed = analyticsRangeInput.safeParse(search);
		return parsed.success ? parsed.data : {};
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (entry.status === "authenticated" && entry.user.roles.includes("technician") && !entry.eligible) {
			throw redirect({ to: "/technician/status" });
		}
	},
	loaderDeps: ({ search }) => search,
	loader: async ({ context: { auth, queryClient }, deps }) => {
		const scope = accountScope(auth);
		if (scope && auth.status === "authenticated" && auth.canAccessTechnicianDashboard && auth.technicianStatus
			&& auth.user.roles.includes("technician")) {
			const data = await queryClient.fetchQuery(technicianAnalyticsQuery(scope, auth.technicianStatus.id, deps)).catch(() => null);
			if (data) return { scope, range: deps, data };
		}
		return null;
	},
	component: TechnicianAnalyticsRoute,
});

type AnalyticsData = Awaited<ReturnType<typeof getTechnicianAnalytics>>;
type ActivityEvent = AnalyticsData["activity"][number];
const counts = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const closedLabels = { completed: "Service completed", visit_only: "Visit only", cancelled: "Cancelled" };

function TechnicianAnalyticsRoute() {
	const auth = useLiveAccount();
	const scope = accountScope(auth);
	const entry = getRouteEntry(auth);
	const range = Route.useSearch();
	const initial = Route.useLoaderData();
	const navigate = Route.useNavigate();
	if (entry.status === "unavailable") {
		return <PublicLayout><p role="alert">Session unavailable. Please try again later.</p></PublicLayout>;
	}
	if (entry.status !== "authenticated" || !entry.eligible || !entry.profile || !entry.user.roles.includes("technician") || !scope) {
		return <PublicLayout><p role="alert">Analytics is only available to approved, active technicians.</p></PublicLayout>;
	}
	const initialData = initial?.scope === scope && initial.data.technicianId === entry.profile.id
		&& initial.range.preset === range.preset && initial.range.from === range.from && initial.range.to === range.to
		? initial.data : undefined;
	return (
		<TechnicianLayout user={{
			...entry.user, technicianStatus: entry.profile,
			profileImageUrl: entry.profile.hasPhoto ? `/api/technician/profile-photo/${entry.profile.id}` : null,
		}}>
			<TechnicianAnalyticsDashboard key={`${scope}:${entry.profile.id}`} scope={scope} technicianId={entry.profile.id}
				range={range} initialData={initialData} onRangeChange={(search) => void navigate({ search, resetScroll: false })} />
		</TechnicianLayout>
	);
}

function TechnicianAnalyticsDashboard({ scope, technicianId, range, initialData, onRangeChange }: {
	scope: string; technicianId: string; range: AnalyticsRange; initialData?: AnalyticsData;
	onRangeChange: (range: AnalyticsRange) => void;
}) {
	const { data, isError, isPending, isPlaceholderData, refetch } = useQuery({
		...technicianAnalyticsQuery(scope, technicianId, range),
		initialData,
		initialDataUpdatedAt: initialData?.asOf.getTime(),
		placeholderData: keepPreviousData,
	});
	const { toast, notify, dismissToast } = useToast();
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [refreshRevision, setRefreshRevision] = useState(0);

	async function refresh() {
		setIsRefreshing(true);
		try {
			await refetch({ cancelRefetch: false, throwOnError: true });
			setRefreshRevision((revision) => revision + 1);
			notify("success", "Analytics updated just now.");
		} catch {
			notify("error", "Analytics couldn’t be refreshed.");
		} finally {
			setIsRefreshing(false);
		}
	}

	const days = data?.daily ?? [];
	const dates = days.map(({ day }) => day);
	const outcomes = data?.outcomes;
	const activity = data?.activity ?? [];
	const noData = isPending ? "Loading analytics…" : "Analytics unavailable.";
	const displayCount = (total: number | undefined) => total === undefined ? "—" : counts.format(total);
	const rangeLabel = data && `${formatIndiaDate(data.from)} – ${formatIndiaDate(data.to)} (IST)`;
	const rating = data?.rating == null ? "—" : `${data.rating.toFixed(1)} / 5`;
	const rate = (count: number | undefined) => count !== undefined && data?.assigned
		? `${(count / data.assigned * 100).toFixed(1)}%` : "—";
	const today = data?.today;

	return (
		<div className="mx-auto w-full max-w-5xl bg-slate-50/80">
			<Toast message={toast} onDismiss={dismissToast} />
			<AnalyticsToolbar title="My Analytics Dashboard" description="Track your bookings, Service Charges, coins and ratings."
				range={range} onRangeChange={onRangeChange} onRefresh={() => void refresh()} isRefreshing={isRefreshing} />
			<div className="space-y-5 px-3 py-4 sm:px-5">
			<div className="min-h-5 text-xs text-slate-600" aria-live="polite">
				{isError ? <p className="text-red-800" role="alert">
					{data ? `Analytics couldn’t be updated. Showing saved data for ${rangeLabel}, as of ${formatIndiaDateTime(data.asOf)}.`
						: "Analytics couldn’t be loaded. Use Refresh to try again."}
				</p> : <p>{isPlaceholderData ? `Loading the new date range. Showing ${rangeLabel}.`
					: data ? `Reporting period: ${rangeLabel} · Updated ${formatIndiaDateTime(data.asOf)}` : "Loading analytics…"}</p>}
			</div>
				<AnalyticsSection title="Key Metrics" icon={BarChart3}>
					<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
						<AnalyticsStat icon={IndianRupee} tone="green" label="Service Charges generated"
							value={data ? formatAnalyticsMoney(data.serviceChargesPaise) : "—"} detail="Razorpay Test Mode · not payout earnings" />
						<AnalyticsStat icon={Wallet} label="Wallet balance" value={data ? `${counts.format(Number(data.coinBalance))} coins` : "—"} detail="Current available coins" />
						<AnalyticsStat icon={CalendarDays} tone="violet" label="Total bookings" value={displayCount(data?.assigned)} detail="Confirmed assignments in this period" />
						<AnalyticsStat icon={Star} tone="amber" label="Average rating" value={rating}
							detail={data ? `${counts.format(data.reviews)} ${data.reviews === 1 ? "review" : "reviews"} in this period` : "By review submission date"} />
					</div>
				</AnalyticsSection>
				<AnalyticsToday stats={[
					{ label: "Bookings today", value: today?.assigned },
					{ label: "Service Charges today", value: today && formatAnalyticsMoney(today.serviceChargesPaise) },
					{ label: "Active bookings", value: today?.active },
					{ label: "Completed today", value: today?.completed },
					{ label: "Visit only today", value: today?.visitOnly },
				]} />
				<AnalyticsSection title="Booking & Wallet Overview" icon={Coins}>
					<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
						<AnalyticsStat label="Completed services" value={displayCount(data?.completed)} detail="Finished services in this period" />
						<AnalyticsStat label="Coins used" value={data ? counts.format(Number(data.coinsUsed)) : "—"} detail="Debited on confirmation in this period" />
						<AnalyticsStat label="Upcoming bookings" value={displayCount(data?.upcoming)} detail="Currently confirmed future slots" />
						<AnalyticsStat label="Visit only" value={displayCount(data?.visitOnly)} detail="Visits closed in this period" />
					</div>
				</AnalyticsSection>
				<AnalyticsRefreshFeedback revision={refreshRevision}>
				<AnalyticsSection title="Service Analytics" icon={TrendingUp}>
				<div className="grid gap-4 md:grid-cols-2">
					<AnalyticsChart title="Service Charges by category" kind="column" unit="INR" labels={data?.chargesByCategory.map(({ category }) => category) ?? []}
						description="Top categories by verified charges on your own bookings in this period."
						series={[{ name: "Service Charges", color: "#059669", values: data?.chargesByCategory.map(({ paise }) => paise) ?? [] }]}
						emptyMessage={data ? "No qualifying Service Charges in this period." : noData} />
					<AnalyticsChart title="Most booked services" kind="bar"
						description="Top subservices by bookings assigned in this period."
						labels={data?.subservices.map(({ name, category }) => `${name} (${category})`) ?? []}
						series={[{ name: "Assigned bookings", color: "#7c3aed", values: data?.subservices.map(({ total }) => total) ?? [] }]}
						emptyMessage={data ? "No subservices booked in this period." : noData} />
					<AnalyticsChart title="Booking activity" kind="line" labels={dates}
						description="Assigned bookings use the assignment creation date. Completed services use the closing date."
						series={[
							{ name: "Assigned", values: days.map(({ assigned }) => assigned) },
							{ name: "Completed", values: days.map(({ completed }) => completed) },
						]} emptyMessage={data ? "No assignments or completed services in this period." : noData} />
					<AnalyticsChart title="Service Charges over time" kind="line" unit="INR" labels={dates}
						description="Verified captures by date on your paid bookings. Excludes refunds and captures that did not confirm a booking."
						series={[{ name: "Service Charges", values: days.map(({ serviceChargesPaise }) => serviceChargesPaise) }]}
						emptyMessage={data ? "No qualifying Service Charges in this period." : noData} />
				</div>
				</AnalyticsSection>
				</AnalyticsRefreshFeedback>
				<AnalyticsSection title="Performance Metrics" icon={CircleCheck}>
					<div className="grid gap-3 sm:grid-cols-3">
						<AnalyticsStat centered icon={CircleCheck} tone="green" label="Completion rate" value={rate(outcomes?.completed)} detail="Of bookings assigned in this period" />
						<AnalyticsStat centered icon={CircleX} tone="rose" label="Cancellation rate" value={rate(outcomes?.cancelled)} detail="Of bookings assigned in this period" />
						<AnalyticsStat centered icon={Star} tone="amber" label="Customer satisfaction" value={rating} detail="Average rating in this period" />
					</div>
				</AnalyticsSection>
				<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="technician-analytics-activity">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div>
							<h2 id="technician-analytics-activity" className="text-lg font-bold text-slate-900">Recent booking activity</h2>
							<p className="mt-1 text-sm text-slate-600">Latest assignment, capture and closing events in this period.</p>
						</div>
						<Link to="/technician/feedback" className="text-sm font-semibold text-brand-700 underline">View feedback</Link>
					</div>
					{activity.length ? <ul className="mt-4 divide-y divide-slate-100">
						{activity.map((row) => <ActivityRow key={`${row.id}:${row.event}`} row={row} />)}
					</ul> : <p className="mt-4 text-sm text-slate-600">{data ? "No booking activity in this period." : noData}</p>}
				</section>
			</div>
		</div>
	);
}

function ActivityRow({ row }: { row: ActivityEvent }) {
	const view = row.status === "confirmed" ? "active" : row.status === "cancelled" ? "cancelled" : "completed";
	const event = row.event === "assigned" ? "Booking assigned" : row.event === "captured" ? "Service Charge captured"
		: row.status in closedLabels ? closedLabels[row.status as keyof typeof closedLabels] : "Booking closed";
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
			<div className="min-w-0">
				<p className="break-words font-semibold text-slate-900">{row.service}</p>
				<p className="text-sm text-slate-600">{event} · <time dateTime={row.at.toISOString()}>{formatIndiaDateTime(row.at)}</time></p>
			</div>
			<Link to="/technician/bookings" search={{ view }} className="text-sm font-semibold text-brand-700 underline">View {view} bookings</Link>
		</li>
	);
}

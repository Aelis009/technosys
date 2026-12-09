import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { AnalyticsToolbar } from "#/features/analytics/AnalyticsDashboard";
import { technicianCountsQuery } from "#/features/admin/admin-queries";
import { AdminDashboardAnalytics, TechnicianApplicationCounts } from "#/features/admin/analytics/AdminDashboardAnalytics";
import { adminDashboardQuery } from "#/features/admin/analytics/admin-dashboard-query";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { analyticsRangeInput } from "#/lib/analytics-range";
import { formatIndiaDate, formatIndiaDateTime } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";

export const Route = createFileRoute("/admin/dashboard")({
	validateSearch: (search) => {
		const parsed = analyticsRangeInput.safeParse(search);
		return parsed.success ? parsed.data : {};
	},
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		const scope = accountScope(context.auth);
		const { entry, queryClient } = context;
		if (!scope || entry.status !== "authenticated" || !entry.user.roles.includes("admin")) return null;
		const [analytics, counts] = await Promise.all([
			queryClient.fetchQuery(adminDashboardQuery(scope, deps)).catch(() => undefined),
			queryClient.fetchQuery(technicianCountsQuery(scope)).catch(() => undefined),
		]);
		return { scope, range: deps, analytics, counts };
	},
	headers: () => ({ "Cache-Control": "private, no-store" }),
	component: AdminDashboardPage,
});

function AdminDashboardPage() {
	const { entry } = Route.useRouteContext();
	const scope = useAccountScope();
	if (entry.status === "unavailable") {
		return <PublicLayout><p role="alert">Session unavailable. Please try again later.</p></PublicLayout>;
	}
	if (!scope || entry.status !== "authenticated" || !entry.user.roles.includes("admin")) {
		return <PublicLayout><p role="alert">You do not have permission to view this page.</p></PublicLayout>;
	}
	return (
		<AdminLayout user={entry.user}>
			<AdminDashboardContent key={scope} scope={scope} />
		</AdminLayout>
	);
}

function AdminDashboardContent({ scope }: { scope: string }) {
	const initial = Route.useLoaderData();
	const range = Route.useSearch();
	const navigate = Route.useNavigate();
	const [isRefreshing, setIsRefreshing] = useState(false);
	const { toast, notify, dismissToast } = useToast();
	const initialAnalytics = initial?.scope === scope && initial.range.preset === range.preset
		&& initial.range.from === range.from && initial.range.to === range.to ? initial.analytics : undefined;
	const analytics = useQuery({
		...adminDashboardQuery(scope, range),
		initialData: initialAnalytics,
		initialDataUpdatedAt: initialAnalytics ? Date.parse(initialAnalytics.asOf) : undefined,
		placeholderData: keepPreviousData,
	});
	const counts = useQuery({
		...technicianCountsQuery(scope),
		initialData: initial?.scope === scope ? initial.counts : undefined,
	});
	const { data } = analytics;

	async function refresh() {
		setIsRefreshing(true);
		const results = await Promise.allSettled([
			analytics.refetch({ cancelRefetch: false, throwOnError: true }),
			counts.refetch({ cancelRefetch: false, throwOnError: true }),
		]);
		setIsRefreshing(false);
		if (results.some(({ status }) => status === "rejected")) {
			notify("error", "Some dashboard data couldn’t be refreshed.");
		} else {
			notify("success", "Dashboard refreshed.");
		}
	}

	return (
		<div className="mx-auto w-full max-w-5xl bg-slate-50/80">
			<AnalyticsToolbar title="Admin Dashboard" description="System-wide booking, payment and technician activity."
				range={range} onRangeChange={(search) => void navigate({ search, resetScroll: false })}
				onRefresh={() => void refresh()} isRefreshing={isRefreshing} />
			<div className="space-y-5 px-3 py-4 sm:px-5">
			<output className="block min-h-5 text-xs text-slate-600">
				{data && (
					<span className="block">
						{formatIndiaDate(data.from)} – {formatIndiaDate(data.to)} (IST) · Last loaded {formatIndiaDateTime(data.asOf)}
					</span>
				)}
				{analytics.isError ? (
					<span className="block text-rose-700">
						{data ? "Analytics couldn’t be refreshed. Showing the last loaded results for this range." : "Analytics couldn’t be loaded. Use Refresh to try again."}
					</span>
				) : analytics.isPlaceholderData ? "Loading the new date range…" : !data && "Loading dashboard analytics…"}
			</output>
			<AdminDashboardAnalytics data={data} unavailable={analytics.isError} />
			<TechnicianApplicationCounts counts={counts.data} unavailable={counts.isError} />
			</div>
			<Toast message={toast} onDismiss={dismissToast} />
		</div>
	);
}

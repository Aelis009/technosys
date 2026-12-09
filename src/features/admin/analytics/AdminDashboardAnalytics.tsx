import { Link } from "@tanstack/react-router";
import { CalendarDays, IndianRupee, Users, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import {
	AnalyticsChart,
	AnalyticsStat,
	AnalyticsToday,
	formatAnalyticsMoney,
} from "#/features/analytics/AnalyticsDashboard";
import type { AdminDashboardAnalytics as DashboardData } from "#/server/features/admin/dashboard-analytics.server";

type TechnicianCounts = Record<"total" | "pending" | "approved" | "rejected", number>;

const technicianSearch = { search: "", status: "pending", category: "", page: 1 } as const;
const linkClass = "font-semibold text-brand-700 underline underline-offset-2";
const panelClass = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const statusLabels = {
	searching: "Searching",
	accepted: "Awaiting payment",
	confirmed: "Confirmed",
	completed: "Completed",
	visit_only: "Visit only",
	cancelled: "Cancelled",
	expired: "Expired",
	payment_expired: "Payment expired",
} as const;

const actionTones = {
	amber: "border-amber-100 bg-amber-50 text-amber-950",
	rose: "border-rose-100 bg-rose-50 text-rose-950",
	neutral: "border-slate-200 bg-white text-slate-900",
};

function ActionCard({ label, value, detail, tone = "neutral", children }: {
	label: string;
	value?: number;
	detail: string;
	tone?: keyof typeof actionTones;
	children: ReactNode;
}) {
	return (
		<div className={`min-w-0 rounded-xl border p-4 shadow-sm ${actionTones[tone]}`}>
			<h3 className="text-sm font-semibold">{label}</h3>
			<p className="text-xl font-bold tabular-nums">{value ?? "—"}</p>
			<p className="text-xs text-slate-600">{detail}</p>
			<div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm">{children}</div>
		</div>
	);
}

function DashboardActions({ data }: { data?: DashboardData }) {
	const approvals = data?.pendingApprovals;
	const total = approvals && Object.values(approvals).reduce((sum, count) => sum + count, 0);
	return (
		<section aria-labelledby="admin-dashboard-actions" className="space-y-2">
			<h2 id="admin-dashboard-actions" className="text-lg font-semibold text-slate-900">Review & follow-up</h2>
			<div className="grid gap-4 lg:grid-cols-3">
				<ActionCard label="Pending approvals" tone="amber" value={total} detail="Current queue · applications, services and profile changes">
					<Link to="/admin/technicians" search={technicianSearch} className={linkClass}>Applications</Link>
					<Link to="/admin/technicians/service-requests" search={{ status: "pending" }} className={linkClass}>Services</Link>
					<Link to="/admin/technicians" search={{ ...technicianSearch, status: "changes" }} className={linkClass}>Profile changes</Link>
				</ActionCard>
				<ActionCard label="Submitted complaints" tone="rose" value={data?.snapshot.submittedComplaints} detail="All submissions to date">
					<Link to="/admin/feedback" search={{ tab: "complaints" }} className={linkClass}>View complaints</Link>
				</ActionCard>
				<ActionCard label="Payment reviews" value={data?.snapshot.paymentReviews} detail="Current manual review queue · Razorpay Test Mode">
					<a href="https://dashboard.razorpay.com/" target="_blank" rel="noreferrer" className={linkClass}>
						Open Razorpay dashboard
					</a>
					{data && data.paymentReviewRows.length > 0 && (
						<details className="w-full">
							<summary className={`w-fit cursor-pointer ${linkClass}`}>View booking receipts</summary>
							<p className="mt-2 text-xs text-slate-600">
								Showing {data.paymentReviewRows.length} of {data.snapshot.paymentReviews}, newest payment attempts first.
								Use these receipts to look up records in Razorpay Test Mode.
							</p>
							<ul className="mt-1 divide-y divide-slate-100 text-xs">
								{data.paymentReviewRows.map(({ requestId, status }) => (
									<li key={requestId} className="py-2">
										<p>{status === "review" ? "Order creation review" : "Refund review"}</p>
										<code className="wrap-anywhere text-slate-600">booking_{requestId.replaceAll("-", "")}</code>
									</li>
								))}
							</ul>
						</details>
					)}
				</ActionCard>
			</div>
		</section>
	);
}

function TechnicianPerformance({ data, emptyMessage }: { data?: DashboardData; emptyMessage: string }) {
	const rows = data?.technicianPerformance ?? [];
	return (
		<section aria-labelledby="admin-technician-performance" className={panelClass}>
			<h2 id="admin-technician-performance" className="font-semibold text-slate-950">Technician performance</h2>
			<p className="mt-1 text-sm text-slate-600">
				Verified bookings, counted by confirmation or service closure date. Ratings use eligible reviews submitted in the selected range.
			</p>
			{data && data.performanceTotal > rows.length && (
				<p className="mt-1 text-xs text-slate-600">Showing {rows.length} of {data.performanceTotal} technicians, ranked by completed services.</p>
			)}
			<div className="mt-4 overflow-x-auto">
				<table className="w-full text-left text-sm">
					<thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
						<tr>
							<th scope="col" className="p-3">Technician</th>
							{["Confirmed", "Completed", "Visit only", "Average rating", "Reviews"].map((label) => (
								<th scope="col" className="whitespace-nowrap p-3 text-right" key={label}>{label}</th>
							))}
						</tr>
					</thead>
					<tbody className="divide-y divide-slate-100">
						{rows.map((row) => (
							<tr key={row.id}>
								<th scope="row" className="min-w-36 p-3 font-medium">
									<Link to="/admin/technicians/$technicianId" params={{ technicianId: row.id }} search={{ ...technicianSearch, status: "all" }} className={linkClass}>
										{row.name}
									</Link>
								</th>
								<td className="p-3 text-right tabular-nums">{row.confirmed}</td>
								<td className="p-3 text-right tabular-nums">{row.completed}</td>
								<td className="p-3 text-right tabular-nums">{row.visitOnly}</td>
								<td className="p-3 text-right tabular-nums">{row.rating === null ? "—" : `${row.rating.toFixed(2)} / 5`}</td>
								<td className="p-3 text-right tabular-nums">{row.reviewCount}</td>
							</tr>
						))}
						{!rows.length && <tr><td colSpan={6} className="p-5 text-center text-slate-600">{emptyMessage}</td></tr>}
					</tbody>
				</table>
			</div>
		</section>
	);
}

export function AdminDashboardAnalytics({ data, unavailable }: { data?: DashboardData; unavailable: boolean }) {
	const daily = data?.daily ?? [];
	const days = daily.map((row) => row.day);
	const categories = data?.chargesByCategory ?? [];
	const topRated = data?.topRated ?? [];
	const statusByName = new Map(data?.statusMix.map(({ status, total }) => [status, total]));
	const statuses = Object.entries(statusLabels).flatMap(([status, label]) => {
		const total = statusByName.get(status as keyof typeof statusLabels);
		return total ? [{ label, total }] : [];
	});
	const emptyMessage = data ? undefined : unavailable ? "Analytics are unavailable." : "Loading analytics…";
	const snapshot = data?.snapshot;
	const today = data?.today;
	const undatedRefunds = snapshot && snapshot.undatedRefundCount > 0
		? ` The daily series excludes ${snapshot.undatedRefundCount} historical processed ${snapshot.undatedRefundCount === 1 ? "refund" : "refunds"} totaling ${formatAnalyticsMoney(snapshot.undatedRefundPaise)} with no recorded date.`
		: "";

	return (
		<>
			<section aria-label="Dashboard totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<AnalyticsStat icon={IndianRupee} tone="green" label="Verified payment collections" value={data ? formatAnalyticsMoney(data.verifiedCollections) : "—"} detail="Gross captured · Razorpay Test Mode" />
				<AnalyticsStat icon={CalendarDays} tone="violet" label="Total booking requests" value={data?.totalRequests ?? "—"}
					detail={data ? `${data.completedServices.toLocaleString("en-IN")} services completed in this period` : "Created in the selected range"} />
				<AnalyticsStat icon={Users} label="New customers" value={snapshot?.newCustomers ?? "—"} detail="Accounts created in this period" />
				<AnalyticsStat icon={Wrench} tone="orange" label="Active technicians" value={snapshot?.activeTechnicians ?? "—"} detail="Currently approved and active" />
			</section>
			<AnalyticsToday stats={[
				{ label: "Collections today · Test Mode", value: today && formatAnalyticsMoney(today.collections) },
				{ label: "Booking requests today", value: today?.requests },
				{ label: "New customers today", value: today?.customers },
				{ label: "Services completed today", value: today?.completed },
			]} />
			<DashboardActions data={data} />
			<div className="grid gap-4 md:grid-cols-2">
				<AnalyticsChart title="Booking status distribution" description="Current status, including expired request and payment windows, for requests created in the selected range."
					kind="donut" labels={statuses.map(({ label }) => label)}
					series={[{ name: "Requests", values: statuses.map(({ total }) => total) }]} emptyMessage={emptyMessage} />
				<AnalyticsChart
					title="Collections trend · Razorpay Test Mode"
					description={`Booking charges (including late captures) and coin-package sales by capture date. Refunds are shown separately by the date confirmed processed.${undatedRefunds}`}
					kind="line"
					unit="INR"
					labels={days}
					series={[
						{ name: "Booking charges", values: daily.map((row) => row.bookingCharges) },
						{ name: "Coin-package sales", values: daily.map((row) => row.coinPackageSales) },
						{ name: "Processed booking refunds", values: daily.map((row) => row.processedRefunds) },
					]}
					emptyMessage={emptyMessage ?? "No captures or dated processed refunds in this range."}
				/>
				<div className="md:col-span-2">
					<AnalyticsChart title="Service Charges by category" kind="column" unit="INR"
						description="Gross booking captures by category in this period, including late captures. Coin packages and refunds are tracked separately."
						labels={categories.map(({ category }) => category)}
						series={[{ name: "Service Charges", color: "#2563eb", values: categories.map(({ paise }) => paise) }]} emptyMessage={emptyMessage} />
				</div>
				<AnalyticsChart
					title="Requests vs completions"
					description="Requests by creation date and completed services by closure date (IST)."
					kind="line"
					labels={days}
					series={[
						{ name: "Requests", values: daily.map((row) => row.requests) },
						{ name: "Completed services", values: daily.map((row) => row.completions) },
					]}
					emptyMessage={emptyMessage}
				/>
				<AnalyticsChart
						title="Top-rated technicians"
						description={data ? `Average rating out of 5, from reviews submitted in the selected range. Minimum ${data.ratingsMinimumReviews} eligible reviews from verified, finished bookings.` : "Average rating out of 5, based on eligible reviews in the selected range."}
						kind="bar"
						maximum={5}
						labels={topRated.map(({ name, reviewCount }) => `${name} (${reviewCount} reviews)`)}
						series={[{ name: "Average rating", values: topRated.map(({ rating }) => rating) }]}
						emptyMessage={emptyMessage ?? "No technicians meet the review threshold in this range."}
				/>
			</div>
			<TechnicianPerformance data={data} emptyMessage={emptyMessage ?? "No technician activity in this date range."} />
		</>
	);
}

export function TechnicianApplicationCounts({ counts, unavailable }: { counts?: TechnicianCounts; unavailable: boolean }) {
	return (
		<section aria-labelledby="admin-application-counts" className="space-y-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 id="admin-application-counts" className="text-lg font-semibold text-slate-900">Technician applications</h2>
					<p className="text-xs text-slate-600">Current snapshot · non-archived technicians</p>
				</div>
				<Link to="/admin/technicians" search={technicianSearch} className={`text-sm ${linkClass}`}>View technician requests</Link>
			</div>
			{unavailable && <output className="block text-sm text-rose-700">
				{counts ? "Technician counts couldn’t be refreshed. Showing the last loaded counts." : "Technician counts couldn’t be loaded."}
			</output>}
			<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
				<AnalyticsStat label="Total technicians" value={counts?.total ?? "—"} />
				<AnalyticsStat label="Pending technicians" value={counts?.pending ?? "—"} />
				<AnalyticsStat label="Approved technicians" value={counts?.approved ?? "—"} />
				<AnalyticsStat label="Rejected technicians" value={counts?.rejected ?? "—"} />
			</div>
		</section>
	);
}

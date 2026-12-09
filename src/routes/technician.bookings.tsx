import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { BookingContactActions } from "#/features/bookings/BookingContactActions";
import { formatBookingAddress } from "#/features/bookings/booking-address";
import { VisitCodeDialog } from "#/features/bookings/VisitCodeDialog";
import { technicianBookingsQuery } from "#/features/bookings/booking-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { paiseToRupees } from "#/lib/rupees";
import { getRouteEntry } from "#/server/auth/state";
import { bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import { technicianBookingView } from "#/server/features/bookings/technician-bookings-model";
import type { VisitStage } from "#/server/features/bookings/booking-visit-model";
import type { getTechnicianBookings } from "#/server/features/bookings/technician-bookings";

export const Route = createFileRoute("/technician/bookings")({
	validateSearch: z.object({ view: technicianBookingView.catch("active").default("active") }),
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (entry.status === "authenticated" && entry.user.roles.includes("technician") && !entry.eligible) {
			throw redirect({ to: "/technician/status" });
		}
		return { entry };
	},
	loaderDeps: ({ search }) => ({ view: search.view }),
	loader: ({ context: { entry, auth, queryClient }, deps: { view } }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.eligible && entry.user.roles.includes("technician")
			? queryClient.fetchQuery(technicianBookingsQuery(scope, view)).catch(() => null)
			: null;
	},
	component: TechnicianBookingsPage,
});

type BookingView = z.infer<typeof technicianBookingView>;
type Rows = Awaited<ReturnType<typeof getTechnicianBookings>>;
const tabs = { active: "Active Bookings", completed: "Completed Bookings", cancelled: "Cancelled" } as const;
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

function TechnicianBookingsPage() {
	const { entry } = Route.useRouteContext();
	const { view } = Route.useSearch();
	const rows = Route.useLoaderData();
	if (entry.status !== "authenticated" || !entry.user.roles.includes("technician") || !entry.eligible) {
		return <PublicLayout><p role="alert">This page is only available to approved, active technicians.</p></PublicLayout>;
	}
	return (
		<TechnicianLayout user={{
			...entry.user, technicianStatus: entry.profile,
			profileImageUrl: entry.profile?.hasPhoto ? `/api/technician/profile-photo/${entry.profile.id}` : null,
		}} pageTitle="Bookings" pageDescription="See your paid appointments and booking history.">
			<nav className="mb-5 flex flex-wrap gap-2" aria-label="Technician booking views">
				{technicianBookingView.options.map((option) => (
					<Link to="/technician/bookings" search={{ view: option }} key={option} aria-current={view === option ? "page" : undefined}
						className={`rounded-lg border px-3 py-2 text-sm font-semibold ${view === option ? "border-brand-200 bg-brand-50 text-brand-800" : "border-slate-200 bg-white text-slate-700"}`}>
						{tabs[option]}
					</Link>
				))}
			</nav>
			<BookingList key={view} initial={rows} view={view} />
		</TechnicianLayout>
	);
}

function BookingList({ initial, view }: { initial: Rows | null; view: BookingView }) {
	const [action, setAction] = useState<{ id: string; stage: VisitStage; date: string; hour: number }>();
	const { toast, notify, dismissToast } = useToast();
	const scope = useAccountScope();
	const { data: rows, isError, isFetching, refetch } = useQuery({
		...technicianBookingsQuery(scope ?? "signed-out", view),
		enabled: Boolean(scope),
		initialData: initial ?? undefined,
	});
	const visit = action && view === "active" ? rows?.find((row) =>
		row.id === action.id && row.status === "confirmed" && row.paymentStatus === "paid"
		&& row.date === action.date && row.hour === action.hour
		&& (row.arrivedAt ? "completion" : "arrival") === action.stage) : undefined;
	useEffect(() => {
		if (action && !visit) setAction(undefined);
	}, [action, visit]);

	return (
		<>
			<Toast message={toast} onDismiss={dismissToast} />
			{!rows && !isError && <p role="status">Loading bookings…</p>}
			{!rows && isError && (
				<div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
					<p role="alert">Bookings couldn’t be loaded.</p>
					<Button size="sm" variant="outline" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>
				</div>
			)}
			{rows?.length === 0 && (
				<div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
					<p>No {view} bookings yet.</p>
					{view === "active" && <Link to="/technician/dashboard" className="mt-2 inline-block font-semibold text-brand-700 underline">View incoming requests</Link>}
				</div>
			)}
			{rows && rows.length > 0 && (
				<ul className="grid gap-3 lg:grid-cols-2">
					{rows.map((row) => {
						const name = row.name?.trim() || "Customer";
						const fullAddress = formatBookingAddress(row.address);
						const status = { confirmed: "Confirmed", completed: "Completed", visit_only: "Visit only", cancelled: "Cancelled" } as const;
						return (
							<li key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
								<div className="flex flex-wrap items-start justify-between gap-2">
									<div>
										<p className="text-xs font-semibold text-brand-700">{row.category}</p>
										<h2 className="break-words font-bold text-slate-950">{row.service}</h2>
									</div>
									<span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
										{row.status === "confirmed" && row.arrivedAt ? "In progress" : row.status in status ? status[row.status as keyof typeof status] : row.status}
									</span>
								</div>
								<p className="mt-2 text-sm text-slate-600">{dateFormat.format(new Date(`${row.date}T00:00:00Z`))} · {bookingSlotLabel(row.hour)} IST</p>
								<p className="mt-1 text-sm text-slate-600">Service Charge: ₹{paiseToRupees(row.charge)}</p>
								<dl className="my-3 space-y-1 border-t border-slate-100 pt-3 text-sm text-slate-700">
									<div><dt className="inline font-semibold">Customer: </dt><dd className="inline break-words">{name}</dd></div>
									{row.phone && <div><dt className="inline font-semibold">Phone: </dt><dd className="inline">{row.phone}</dd></div>}
									<div><dt className="inline font-semibold">Service address: </dt><dd className="inline break-words">{fullAddress}</dd></div>
								</dl>
								<BookingContactActions requestId={row.id} name={name} phone={row.phone} unread={row.unreadMessages}
									notify={notify} onRead={() => void refetch()} />
								{row.status === "confirmed" && row.paymentStatus === "paid" && (
									<Button className="mt-3" size="sm" onClick={() => setAction({
										id: row.id, date: row.date, hour: row.hour, stage: row.arrivedAt ? "completion" : "arrival",
									})}>
										{row.arrivedAt ? "Verify completion" : "Verify arrival"}
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{visit && action && <VisitCodeDialog requestId={visit.id} stage={action.stage}
				close={() => setAction(undefined)} refresh={() => void refetch()} notify={notify} />}
		</>
	);
}

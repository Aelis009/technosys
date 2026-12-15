import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { CalendarDays, ClipboardList, Clock3, Coins, MapPin, Phone, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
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
import { bookingPageSize } from "#/server/features/bookings/booking-pagination";
import { technicianBookingsSearch, technicianBookingView } from "#/server/features/bookings/technician-bookings-model";
import type { VisitStage } from "#/server/features/bookings/booking-visit-model";
import type { getTechnicianBookings } from "#/server/features/bookings/technician-bookings";

export const Route = createFileRoute("/technician/bookings")({
	validateSearch: technicianBookingsSearch,
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (entry.status === "authenticated" && entry.user.roles.includes("technician") && !entry.eligible) {
			throw redirect({ to: "/technician/status" });
		}
		return { entry };
	},
	loaderDeps: ({ search }) => ({ view: search.view, page: search.page ?? 1 }),
	loader: ({ context: { entry, auth, queryClient }, deps: { view, page } }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.eligible && entry.user.roles.includes("technician")
			? queryClient.fetchQuery(technicianBookingsQuery(scope, view, page)).catch(() => null)
			: null;
	},
	component: TechnicianBookingsPage,
});

type BookingView = (typeof technicianBookingView.options)[number];
type Bookings = Awaited<ReturnType<typeof getTechnicianBookings>>;
const tabs = { active: "Active Bookings", completed: "Completed Bookings", cancelled: "Cancelled" } as const;
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const coinFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function TechnicianBookingsPage() {
	const { entry } = Route.useRouteContext();
	const { view, page = 1 } = Route.useSearch();
	const bookings = Route.useLoaderData();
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
			<BookingList key={`${view}:${page}`} initial={bookings} view={view} page={page} />
		</TechnicianLayout>
	);
}

function BookingList({ initial, view, page }: { initial: Bookings | null; view: BookingView; page: number }) {
	const [action, setAction] = useState<{ id: string; stage: VisitStage; date: string; hour: number }>();
	const { toast, notify, dismissToast } = useToast();
	const scope = useAccountScope();
	const navigate = Route.useNavigate();
	const { data, isError, isFetching, refetch } = useQuery({
		...technicianBookingsQuery(scope ?? "signed-out", view, page),
		enabled: Boolean(scope),
		initialData: initial ?? undefined,
	});
	const rows = data?.rows;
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
				<ul aria-label={tabs[view]} className={`grid gap-4 ${view === "active" ? "" : "xl:grid-cols-2"}`}>
					{rows.map((row) => {
						const name = row.name?.trim() || "Customer";
						const fullAddress = formatBookingAddress(row.address);
						const active = row.status === "confirmed" && row.paymentStatus === "paid";
						const status = { confirmed: "Confirmed", completed: "Completed", visit_only: "Visit only", cancelled: "Cancelled" } as const;
						const statusLabel = row.status === "confirmed" && row.arrivedAt ? "In progress" : status[row.status as keyof typeof status] ?? "Booking";
						return (
							<li key={row.id} className="grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:flex lg:items-start">
								<div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
									{row.imageUrl && /^https:\/\//i.test(row.imageUrl) ? (
										<img src={row.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-14 shrink-0 rounded-xl object-cover sm:size-20" />
									) : (
										<div className="grid size-14 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 sm:size-20">
											<ClipboardList aria-hidden="true" className="size-6" />
										</div>
									)}
									<div className="min-w-0 flex-1">
										<p className="text-xs font-semibold text-brand-700">{row.category}</p>
										<div className="mt-0.5 flex flex-wrap items-center gap-2">
											<h2 className="break-words text-base font-bold text-slate-950 sm:text-lg">{row.service}</h2>
											<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
												active && !row.arrivedAt ? "bg-amber-100 text-amber-900" :
													active || row.status === "completed" || row.status === "visit_only" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"
											}`}>{statusLabel}</span>
										</div>
										<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
											<span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" className="size-4" />{dateFormat.format(new Date(`${row.date}T00:00:00Z`))}</span>
											<span className="inline-flex items-center gap-1.5"><Clock3 aria-hidden="true" className="size-4" />{bookingSlotLabel(row.hour)} IST</span>
										</div>
										<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
											{row.paymentStatus === "paid" && <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
												<Coins aria-hidden="true" className="size-4" />{coinFormat.format(Number(row.coins))} coins used
											</span>}
											<span className="text-slate-600">Service Charge: ₹{paiseToRupees(row.charge)}</span>
										</div>
										<dl className="mt-3 space-y-1.5 rounded-xl border border-sky-100 bg-sky-50/60 p-3 text-sm text-slate-700">
											<div className="flex items-start gap-2"><UserRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-600" /><div><dt className="inline font-semibold">Customer: </dt><dd className="inline break-words">{name}</dd></div></div>
											<div className="flex items-start gap-2"><MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-500" /><div><dt className="inline font-semibold">Service address: </dt><dd className="inline break-words">{fullAddress}</dd></div></div>
											{row.phone && <div className="flex items-start gap-2"><Phone aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-500" /><div><dt className="inline font-semibold">Phone: </dt><dd className="inline break-words">{row.phone}</dd></div></div>}
										</dl>
									</div>
								</div>
								{active && <div className="grid gap-2 sm:ml-[6rem] lg:ml-0 lg:w-44 lg:shrink-0">
									<Button fullWidth onClick={() => setAction({
										id: row.id, date: row.date, hour: row.hour, stage: row.arrivedAt ? "completion" : "arrival",
									})}>
										{row.arrivedAt ? "Verify completion" : "I Have Arrived"}
									</Button>
									<BookingContactActions requestId={row.id} name={name} phone={row.phone} unread={row.unreadMessages}
										stacked notify={notify} onRead={() => void refetch()} />
								</div>}
							</li>
						);
					})}
				</ul>
			)}
			{data && data.total > bookingPageSize && (
				<div className="mt-5">
					<Pagination label={`${tabs[view]} pagination`} page={data.page} totalItems={data.total}
						pageSize={bookingPageSize} onPageChange={(next) => void navigate({ search: { view, page: next === 1 ? undefined : next } })} />
				</div>
			)}
			{visit && action && <VisitCodeDialog key={`${visit.id}:${action.stage}`} requestId={visit.id} stage={action.stage}
				close={() => setAction(undefined)} refresh={() => void refetch()} notify={notify} />}
		</>
	);
}

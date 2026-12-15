import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, ClipboardCheck, ClipboardList, Clock3, Star, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { BookingContactActions } from "#/features/bookings/BookingContactActions";
import { formatBookingAddress } from "#/features/bookings/booking-address";
import { BookingComplaintDialog, BookingReviewDialog, CancelBookingDialog, RescheduleBookingDialog } from "#/features/bookings/CustomerBookingDialogs";
import { RatingStars } from "#/features/bookings/RatingStars";
import { customerBookingsQuery } from "#/features/bookings/booking-queries";
import { useAccountScope } from "#/features/live/live-query";
import { BookingPaymentButton, CheckBookingPayment } from "#/features/customer/BookingPaymentButton";
import { paiseToRupees } from "#/lib/rupees";
import { bookingPageSize } from "#/server/features/bookings/booking-pagination";
import { bookingRetryMs, bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import type { getCustomerBookingRequests } from "#/server/features/bookings/customer-requests";

type Requests = Awaited<ReturnType<typeof getCustomerBookingRequests>>;
type RequestRow = Requests["current"][number];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

function paymentWindowEnded(row: RequestRow, now: number) {
	return row.status === "payment-expired" || (row.status === "accepted" && row.paymentDeadline !== null && now >= row.paymentDeadline);
}

function searchEnded(row: RequestRow, now: number) {
	return row.status === "expired" || (row.status === "searching" && now >= row.expiresAt);
}

function remaining(deadline: number, now: number) {
	const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function BookingProgress({ progress, visitOnly, isClosedEarly }: {
	progress: number; visitOnly: boolean; isClosedEarly: boolean;
}) {
	const steps = [
		{ label: "Placed", icon: Clock3 }, { label: "Confirmed", icon: CheckCircle2 },
		{ label: visitOnly ? "Arrived" : "Working", icon: Wrench },
		{ label: visitOnly ? "Visit only" : "Completed", icon: ClipboardCheck },
	];
	return (
		<ol aria-label="Booking progress" className="isolate grid grid-cols-4 text-center lg:min-w-72">
			{steps.map(({ label, icon: Icon }, index) => (
				<li key={label} aria-current={index === progress && !isClosedEarly ? "step" : undefined}
					className={`relative flex flex-col items-center gap-1.5 text-xs font-medium ${index <= progress ? "text-emerald-800" : "text-slate-600"}`}>
					{index > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-4 -z-10 h-0.5 w-full ${index <= progress ? "bg-emerald-500" : "bg-slate-200"}`} />}
					<span className={`grid size-8 place-items-center rounded-full ring-4 ring-white ${index <= progress ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500"}`}>
						<Icon aria-hidden="true" className="size-4" />
					</span>
					{label}
				</li>
			))}
		</ol>
	);
}

function BookingCard({ row, now, checkoutEnabled, refresh, notify }: {
	row: RequestRow; now: number; checkoutEnabled: boolean; refresh: () => Promise<void>;
	notify: ReturnType<typeof useToast>["notify"];
}) {
	const [dialog, setDialog] = useState<{ kind: "reschedule"; date: string; hour: number } | { kind: "review" | "complaint" | "cancel" }>();
	const ended = searchEnded(row, now);
	const searching = row.status === "searching" && !ended;
	const paymentExpired = paymentWindowEnded(row, now);
	const paymentPending = row.status === "accepted" && !paymentExpired;
	const confirmed = row.status === "confirmed";
	const completed = row.status === "completed";
	const visitOnly = row.status === "visit_only";
	const cancelled = row.status === "cancelled";
	const canCancel = confirmed && !row.arrivedAt && row.paymentStatus === "paid";
	const inProgress = confirmed && Boolean(row.arrivedAt);
	const progress = completed || visitOnly ? 3 : inProgress ? 2 : row.technician ? 1 : 0;
	const technicianName = row.technician?.name?.trim() || "Technician";
	const paymentNeedsReview = row.paymentStatus === "review" || row.paymentStatus === "creating";
	const refundStatus = row.paymentStatus === "refund_pending" ? "Full refund pending."
		: row.paymentStatus === "refund_review" ? "Refund needs support review."
		: row.paymentStatus === "refunded" ? "Service Charge refunded." : null;
	const retryAt = row.retryAt ?? row.expiresAt + bookingRetryMs;
	return (
		<li className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
			<div className="grid gap-4 lg:grid-cols-[1fr_auto]">
				<div className="flex min-w-0 items-start gap-3">
					{row.imageUrl && /^https:\/\//i.test(row.imageUrl) ? (
						<img src={row.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-14 shrink-0 rounded-xl object-cover sm:size-20" />
					) : (
						<div aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 sm:size-20">
							<ClipboardList className="size-6" />
						</div>
					)}
					<div className="min-w-0">
						<h2 className="break-words font-bold text-slate-950">{row.serviceName}</h2>
						<p className="mt-0.5 text-sm font-semibold text-brand-700">₹{paiseToRupees(row.charge)}</p>
						<dl className="mt-3 space-y-1 text-sm text-slate-700">
							<div><dt className="inline font-semibold">Date: </dt><dd className="inline">{dateFormat.format(new Date(`${row.date}T00:00:00Z`))}</dd></div>
							<div><dt className="inline font-semibold">Time: </dt><dd className="inline">{bookingSlotLabel(row.hour)} IST</dd></div>
							<div><dt className="inline font-semibold">Service address: </dt><dd className="inline break-words">{formatBookingAddress(row.address)}</dd></div>
						</dl>
						{row.technician ? (
							<div className="mt-2 text-sm text-slate-700">
								<p><strong>Technician:</strong> {technicianName}</p>
								{row.technician.phone && <p><strong>Phone:</strong> {row.technician.phone}</p>}
							</div>
						) : !ended && !paymentExpired && !cancelled && (
							<p className="mt-1 text-sm text-slate-600">Technician details and chat unlock after payment is verified.</p>
						)}
					</div>
				</div>
				<BookingProgress progress={progress} visitOnly={visitOnly} isClosedEarly={ended || cancelled || paymentExpired} />
			</div>
			<div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
				<p role="status" className="text-sm font-semibold text-slate-800">
					{completed ? "Completed." : visitOnly ? "Visit only." : cancelled ? "Cancelled." : inProgress ? "Arrival verified — service in progress." : confirmed ? "Payment verified — booking confirmed." : ended ? "No technician accepted." : searching ? "Finding a technician…" : paymentExpired
						? refundStatus ? "Booking not confirmed." : "Payment window expired. The slot has been released." : "Technician accepted — payment pending."}
				</p>
				{searching && <span className="text-sm tabular-nums text-slate-600">{remaining(row.expiresAt, now)}</span>}
				{paymentPending && row.paymentDeadline !== null && (
					<div className="flex flex-wrap items-center gap-3">
						<span className="text-sm tabular-nums text-slate-600">Slot held for {remaining(row.paymentDeadline, now)}</span>
						<BookingPaymentButton requestId={row.id} enabled={checkoutEnabled && !paymentNeedsReview} refresh={refresh} notify={notify} />
					</div>
				)}
				{row.paymentStatus === "open" && (
					<CheckBookingPayment requestId={row.id} refresh={refresh} notify={notify} />
				)}
				{(ended || paymentExpired) && (
					ended && now < retryAt ? <span className="text-sm text-slate-600">Book Again in {remaining(retryAt, now)}</span> : (
						<Link className="rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
							to="/" hash="services" search={{ category: row.categoryId, service: row.subcategoryId, address: row.addressId, book: true }}>
							Book Again
						</Link>
					)
				)}
				{confirmed && row.paymentStatus === "paid" && row.technician && (
					<BookingContactActions requestId={row.id} name={technicianName} phone={row.technician.phone}
						unread={row.unreadMessages} notify={notify} onRead={() => void refresh().catch(() => {})} />
				)}
				{canCancel && (
					<div className="flex flex-wrap gap-2">
						<Button size="sm" variant="outline" onClick={() => setDialog({ kind: "reschedule", date: row.date, hour: row.hour })}>Reschedule</Button>
						<Button size="sm" variant="controlDanger" onClick={() => setDialog({ kind: "cancel" })}>Cancel booking</Button>
					</div>
				)}
				{(completed || visitOnly) && row.paymentStatus === "paid" && (
					row.reviewRating ? <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
						<RatingStars rating={row.reviewRating} label="Your rating" />
					</span> : <Button size="sm" variant="outline" leftIcon={<Star aria-hidden="true" className="size-4" />}
						onClick={() => setDialog({ kind: "review" })}>Rate booking</Button>
				)}
				{(completed || visitOnly) && row.paymentStatus === "paid" && (
					row.complaintSubmitted ? <span className="text-sm font-medium text-slate-600">Complaint submitted</span>
						: <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "complaint" })}>Report an issue</Button>
				)}
			</div>
			{dialog?.kind === "cancel" && (
				<CancelBookingDialog requestId={row.id} serviceName={row.serviceName} charge={row.charge}
					refresh={refresh} notify={notify} close={() => setDialog(undefined)} />
			)}
			{dialog?.kind === "reschedule" && confirmed && !row.arrivedAt && (
				<RescheduleBookingDialog requestId={row.id} originalDate={dialog.date} originalHour={dialog.hour}
					refresh={refresh} notify={notify} close={() => setDialog(undefined)} />
			)}
			{dialog?.kind === "review" && !row.reviewRating && (
				<BookingReviewDialog requestId={row.id} serviceId={row.subcategoryId} refresh={refresh} notify={notify} close={() => setDialog(undefined)} />
			)}
			{dialog?.kind === "complaint" && !row.complaintSubmitted && (
				<BookingComplaintDialog requestId={row.id} refresh={refresh} notify={notify} close={() => setDialog(undefined)} />
			)}
			{paymentPending && (!checkoutEnabled || paymentNeedsReview) && (
				<p className="mt-2 text-sm text-slate-700">
					{paymentNeedsReview ? "Checkout attempt is being checked." : "Razorpay booking payments are not enabled."}
				</p>
			)}
			{paymentPending && checkoutEnabled && (
				<p className="mt-2 text-sm text-slate-600">
					If you cancel after payment is confirmed, the Service Charge won’t be refunded.
				</p>
			)}
			{refundStatus && <p role="status" className="mt-2 text-sm font-medium text-slate-700">{refundStatus}</p>}
			{cancelled && row.paymentStatus === "paid" && (
				<p className="mt-2 text-sm text-slate-600">The Service Charge was not refunded.</p>
			)}
		</li>
	);
}

export function CustomerBookingPage({ initialRequests, sent, selectedView, page = 1 }: {
	initialRequests: Requests | null; sent?: boolean; selectedView?: "current" | "history"; page?: number;
}) {
	const { toast, notify, dismissToast } = useToast();
	const navigate = useNavigate({ from: "/customer/bookings" });
	const scope = useAccountScope();
	const { data: requests, dataUpdatedAt, isError, isFetching, refetch } = useQuery({
		...customerBookingsQuery(scope ?? "signed-out", selectedView === "current" ? 1 : page),
		enabled: Boolean(scope),
		initialData: initialRequests ?? undefined,
	});
	const [clock, setNow] = useState(initialRequests?.serverNow);
	const now = clock ?? requests?.serverNow ?? 0;
	const current = requests?.current ?? [];
	const historyTotal = requests?.history.total ?? 0;
	const view = selectedView ?? (page > 1 || (!current.length && historyTotal) ? "history" : "current");
	const visible = view === "current" ? current : requests?.history.rows ?? [];
	const hasCountdown = visible.some((row) =>
		((row.status === "searching" || row.status === "expired") && now < row.expiresAt + bookingRetryMs)
		|| (row.status === "accepted" && row.paymentDeadline !== null && now < row.paymentDeadline));

	const refresh = useCallback(async () => {
		await refetch();
	}, [refetch]);

	useEffect(() => {
		if (sent === undefined) return;
		notify("success", sent ? "Request sent. We’re looking for a technician." : "This service already has a request in progress.");
		void navigate({ search: (previous) => ({ ...previous, sent: undefined }), replace: true });
	}, [navigate, notify, sent]);

	useEffect(() => {
		if (!requests) return;
		const offset = requests.serverNow - dataUpdatedAt;
		setNow(Date.now() + offset);
		if (!hasCountdown) return;
		const timer = window.setInterval(() => setNow(Date.now() + offset), 1000);
		return () => window.clearInterval(timer);
	}, [hasCountdown, requests, dataUpdatedAt]);

	useEffect(() => {
		if (!requests) return;
		// A search or payment deadline can pass without a database write or live event.
		// Fetch again so the server moves the booking into the correct history page.
		const deadline = requests.current.reduce((next, row) => {
			if (row.status === "searching") return Math.min(next, row.expiresAt);
			if (row.status === "accepted" && row.paymentDeadline !== null) return Math.min(next, row.paymentDeadline);
			return next;
		}, Infinity);
		if (!Number.isFinite(deadline)) return;
		const elapsed = Date.now() - dataUpdatedAt;
		const timer = window.setTimeout(() => void refresh(), Math.max(0, deadline - requests.serverNow - elapsed));
		return () => window.clearTimeout(timer);
	}, [requests, dataUpdatedAt, refresh]);

	return (
		<div className="bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
			<div className="mx-auto max-w-5xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
				<Toast message={toast} onDismiss={dismissToast} />
				<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
					<h1 className="text-xl font-bold text-slate-950 sm:text-2xl">My Bookings</h1>
					<Link to="/" search={{}} hash="services" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
						<ArrowLeft aria-hidden="true" className="size-4" /> Browse services
					</Link>
				</div>
				<div aria-label="Booking views" className="mb-4 flex gap-2">
					{(["current", "history"] as const).map((option) => (
						<button key={option} type="button" aria-pressed={view === option}
							onClick={() => { if (view !== option) void navigate({ search: { view: option } }); }}
							className={`rounded-lg border px-3 py-2 text-sm font-semibold ${view === option ? "border-brand-200 bg-brand-50 text-brand-800" : "border-slate-200 text-slate-700"}`}>
							{option === "current" ? `Current (${current.length})` : `History (${historyTotal})`}
						</button>
					))}
				</div>
				{!requests ? (
					<div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
						<p role={isError ? "alert" : "status"}>{isError ? "Bookings couldn’t be loaded." : "Loading bookings…"}</p>
						{isError && <Button size="sm" variant="outline" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>}
					</div>
				) : visible.length ? (
					<ul aria-label={view === "history" ? "Booking history" : "Current bookings"} className="space-y-3">{visible.map((row) => (
						<BookingCard key={row.id} row={row} now={now} checkoutEnabled={requests.checkoutEnabled} refresh={refresh} notify={notify} />
					))}</ul>
				) : (
					<p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
						{view === "history" ? "No past bookings yet." : "No current bookings. Browse services to send a request."}
					</p>
				)}
				{view === "history" && requests && historyTotal > bookingPageSize && (
					<div className="mt-5">
						<Pagination label="Booking history pagination" page={requests.history.page} totalItems={historyTotal}
							pageSize={bookingPageSize} onPageChange={(next) => void navigate({ search: { view, page: next === 1 ? undefined : next } })} />
					</div>
				)}
			</div>
		</div>
	);
}

import { ClipboardList } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { useLiveUpdates } from "#/features/live/LiveUpdates";
import { bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import { getTechnicianBookingOffers, respondToBookingOffer } from "#/server/features/bookings/technician-offers";

type Dashboard = Awaited<ReturnType<typeof getTechnicianBookingOffers>>;
type Offer = Dashboard["incoming"][number];
type Action = "accept" | "decline";
const offerTopics = ["booking", "wallet", "catalog", "availability", "profile"] as const;
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const messages = {
	accepted: ["success", "Request accepted. Slot and coins reserved while the customer pays."],
	declined: ["success", "Request declined."],
	closed: ["error", "This request is no longer open."],
	unavailable: ["error", "You’re no longer eligible for this request or the slot is reserved."],
	"insufficient-coins": ["error", "You don’t have enough available coins to accept this request."],
} as const;

function countdown(deadline: number, now: number) {
	const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function OfferDetails({ offer }: { offer: Offer }) {
	return (
		<div className="min-w-0">
			<p className="text-xs font-semibold text-brand-700">{offer.category}</p>
			<h3 className="mt-1 break-words font-semibold text-slate-950">{offer.service}</h3>
			<p className="mt-2 text-sm text-slate-600">
				{dateFormat.format(new Date(`${offer.date}T00:00:00Z`))} · {bookingSlotLabel(offer.hour)} IST
			</p>
			<p className="mt-1 break-words text-sm text-slate-600">{offer.city}, {offer.pin} · {offer.coins} coins</p>
		</div>
	);
}

export function IncomingBookingRequests({ initial }: { initial: Dashboard | null }) {
	const { toast, notify, dismissToast } = useToast();
	const [data, setData] = useState(initial);
	const [clock, setClock] = useState(() => ({
		now: initial?.serverNow ?? Date.now(),
		offset: initial ? initial.serverNow - Date.now() : 0,
	}));
	const [refreshing, setRefreshing] = useState(false);
	const [loadError, setLoadError] = useState(!initial);
	const [actions, setActions] = useState<Partial<Record<string, Action>>>({});
	const refresh = useCallback(async () => {
		const next = await getTechnicianBookingOffers();
		setData((previous) => !previous || next.serverNow >= previous.serverNow ? next : previous);
		setClock({ now: next.serverNow, offset: next.serverNow - Date.now() });
		setLoadError(false);
	}, []);

	useLiveUpdates(offerTopics, refresh);

	const nextPaymentDeadline = data?.waiting.reduce(
		(next, row) => Math.min(next, row.deadline), Infinity,
	) ?? Infinity;
	useEffect(() => {
		if (!Number.isFinite(nextPaymentDeadline)) return;
		const timer = window.setTimeout(() => {
			void refresh().catch(() => setLoadError(true));
		}, Math.max(0, nextPaymentDeadline - clock.offset - Date.now()) + 100);
		return () => window.clearTimeout(timer);
	}, [nextPaymentDeadline, clock.offset, refresh]);

	const ticking = Boolean(data?.incoming.length || data?.waiting.length);
	useEffect(() => {
		if (!ticking) return;
		const timer = window.setInterval(() => setClock((current) => ({ ...current, now: Date.now() + current.offset })), 1000);
		return () => window.clearInterval(timer);
	}, [ticking]);

	async function respond(requestId: string, action: Action) {
		if (actions[requestId]) return;
		setActions((previous) => ({ ...previous, [requestId]: action }));
		try {
			const result = await respondToBookingOffer({ data: { requestId, action } });
			const [tone, message] = messages[result];
			notify(tone, message);
			await refresh().catch(() => setLoadError(true));
		} catch {
			notify("error", "Your response couldn’t be saved. Try again.");
		} finally {
			setActions((previous) => {
				const next = { ...previous };
				delete next[requestId];
				return next;
			});
		}
	}

	const incoming = data?.incoming.filter((row) => row.deadline > clock.now) ?? [];
	const waiting = data?.waiting.filter((row) => row.deadline > clock.now) ?? [];
	return (
		<div className="space-y-5">
			<Toast message={toast} onDismiss={dismissToast} />
			{data && (
				<div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
					<p><strong className="text-slate-950">{data.available}</strong> available coins</p>
					<p><strong className="text-slate-950">{data.reserved}</strong> reserved coins</p>
				</div>
			)}
			{loadError && (
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
					<p role="alert">Incoming requests couldn’t be refreshed.</p>
					<Button variant="outline" size="sm" isLoading={refreshing} onClick={async () => {
						setRefreshing(true);
						try { await refresh(); } catch { notify("error", "Unable to load incoming requests."); }
						finally { setRefreshing(false); }
					}}>Try again</Button>
				</div>
			)}
			{waiting.length > 0 && (
				<section aria-label="Waiting for payment" className="space-y-3">
					<h2 className="font-semibold text-slate-950">Waiting for payment</h2>
					<ul className="space-y-3">
						{waiting.map((offer) => (
							<li key={offer.id} className="rounded-xl border border-amber-200 bg-amber-50 p-4">
								<OfferDetails offer={offer} />
								<p className="mt-3 text-sm font-semibold text-amber-900">Slot and coins held for {countdown(offer.deadline, clock.now)}</p>
								<p className="mt-1 text-sm text-slate-700">Wait for payment confirmation before travelling. Customer details remain private.</p>
							</li>
						))}
					</ul>
				</section>
			)}
			{incoming.length ? (
				<ul aria-label="New requests" className="space-y-3">
					{incoming.map((offer) => (
						<li key={offer.id} className="rounded-xl border border-slate-200 bg-white p-4">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<OfferDetails offer={offer} />
								<p className="text-sm font-semibold tabular-nums text-slate-600">{countdown(offer.deadline, clock.now)} left</p>
							</div>
							<div className="mt-4 flex flex-wrap gap-2">
								<Button size="sm" disabled={Boolean(actions[offer.id])} isLoading={actions[offer.id] === "accept"}
									onClick={() => void respond(offer.id, "accept")}>Accept</Button>
								<Button variant="outline" size="sm" disabled={Boolean(actions[offer.id])} isLoading={actions[offer.id] === "decline"}
									onClick={() => void respond(offer.id, "decline")}>Decline</Button>
							</div>
						</li>
					))}
				</ul>
			) : data && (
				<section className="grid min-h-56 place-items-center rounded-xl border border-slate-200 bg-white p-6 text-center">
					<div>
						<ClipboardList aria-hidden="true" className="mx-auto mb-3 size-8 text-brand-700" />
						<h2 className="font-semibold text-slate-950">No incoming requests</h2>
						<p className="mt-1 text-sm text-slate-600">New service requests will appear here.</p>
					</div>
				</section>
			)}
		</div>
	);
}

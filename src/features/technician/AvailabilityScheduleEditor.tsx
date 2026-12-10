import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { useLiveUpdates } from "#/features/live/LiveUpdates";
import {
	getOwnAvailabilitySchedule,
	saveOwnAvailabilitySchedule,
} from "#/server/features/technician/availabilitySchedule";
import {
	availabilityDateSchema,
	availabilityHours,
	availabilityTimeZone,
	canAddAvailabilityHour,
	getAvailabilityClock,
} from "./availabilitySchedule";

type Result = Awaited<ReturnType<typeof getOwnAvailabilitySchedule>>;
type Schedule = Extract<Result, { ok: true }>;
type Failure = Extract<Result, { ok: false }>["reason"];

const messages: Record<Failure, string> = {
	"past-date": "Choose today or a future date (India Standard Time).",
	"elapsed-slot":
		"One or more selected slots have started. Deselect those slots and try again.",
	"reserved-slot": "A selected slot is reserved for a booking. Reload this date before editing it.",
	ineligible: "Only approved, active technicians can manage availability.",
};

const slotColors = {
	Selected: "border-brand-300 bg-brand-50 text-brand-800",
	Existing: "border-emerald-300 bg-emerald-50 text-emerald-800",
	Reserved: "border-amber-300 bg-amber-50 text-amber-900",
	Elapsed: "border-slate-300 bg-slate-100 text-slate-600",
	"Work done": "border-slate-700 bg-slate-700 text-white",
	Available: "border-slate-200 bg-white text-slate-700",
};

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const availabilityTopics = ["availability", "booking", "profile"] as const;

export function AvailabilityScheduleEditor({
	initial,
}: {
	initial: Result | null;
}) {
	const [schedule, setSchedule] = useState(initial?.ok ? initial : null);
	const [date, setDate] = useState(initial?.ok ? initial.date : "");
	const [selected, setSelected] = useState(
		() => new Set(initial?.ok ? initial.hours : []),
	);
	const [busy, setBusy] = useState<"loading" | "saving" | null>(null);
	const [revision, setRevision] = useState(0);
	const [error, setError] = useState<string | null>(
		initial?.ok
			? null
			: initial
				? messages[initial.reason]
				: "Availability could not be loaded. Try again.",
	);
	const { toast, notify, dismissToast } = useToast();
	const [clock, setClock] = useState(() =>
		initial?.ok ? initial.clock : null,
	);
	const existing = new Set(schedule?.hours);
	const reserved = new Set(schedule?.reservedHours);
	const completed = new Set(schedule?.completedHours);
	const isLoaded = schedule?.date === date;
	const isPastDate = clock !== null && date < clock.today;
	const dirty =
		selected.size !== existing.size ||
		[...selected].some((hour) => !existing.has(hour));
	useLiveUpdates(availabilityTopics, () => setRevision((value) => value + 1));
	useEffect(() => {
		function updateClock() {
			const now = getAvailabilityClock(new Date());
			setClock((previous) => previous?.today === now.today && previous.hour === now.hour ? previous : now);
		}
		const timer = window.setInterval(updateClock, 5_000);
		window.addEventListener("focus", updateClock);
		return () => {
			window.clearInterval(timer);
			window.removeEventListener("focus", updateClock);
		};
	}, []);
	const updateSchedule = useEffectEvent((result: Schedule) => {
		const baseline = new Set(schedule?.hours);
		setSelected((draft) => {
			const next = new Set(result.hours);
			for (const hour of draft) if (!baseline.has(hour)) next.add(hour);
			for (const hour of baseline) if (!draft.has(hour) && !result.reservedHours.includes(hour)) next.delete(hour);
			return next;
		});
		setSchedule(result);
		setClock(result.clock);
	});

	useEffect(() => {
		if (!revision || busy || !availabilityDateSchema.safeParse(date).success) return;
		let current = true;
		void getOwnAvailabilitySchedule({ data: { date } }).then((result) => {
			if (current && result.ok) updateSchedule(result);
		}).catch(() => {});
		return () => { current = false; };
	}, [busy, date, revision]);

	function applySchedule(next: Schedule) {
		setSchedule(next);
		setDate(next.date);
		setSelected(new Set(next.hours));
		setClock(next.clock);
	}

	async function load(nextDate?: string) {
		setDate(nextDate ?? "");
		setSchedule(null);
		setSelected(new Set());
		setError(null);
		if (
			nextDate !== undefined &&
			!availabilityDateSchema.safeParse(nextDate).success
		)
			return;
		setBusy("loading");
		try {
			const result = await getOwnAvailabilitySchedule({
				data: nextDate ? { date: nextDate } : {},
			});
			if (result.ok) applySchedule(result);
			else {
				setError(messages[result.reason]);
				if ("clock" in result) setClock(result.clock);
			}
		} catch {
			setError("Availability could not be loaded. Try again.");
		} finally {
			setBusy(null);
		}
	}

	async function save() {
		if (!isLoaded || isPastDate || busy || !dirty) return;
		setBusy("saving");
		setError(null);
		try {
			const result = await saveOwnAvailabilitySchedule({
				data: { date, hours: [...selected] },
			});
			if (result.ok) {
				applySchedule(result);
				notify("success", "Availability saved.");
			} else {
				setError(messages[result.reason]);
				if ("clock" in result) setClock(result.clock);
			}
		} catch {
			notify("error", "Availability could not be saved. Try again.");
		} finally {
			setBusy(null);
		}
	}

	const canAdd = (hour: number) =>
		clock !== null && canAddAvailabilityHour(date, hour, clock);

	return (
		<section
			aria-label="Availability schedule"
			className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
		>
			<Toast message={toast} onDismiss={dismissToast} />
			<div className="flex flex-wrap items-end justify-between gap-4">
				<label className="grid gap-1.5 text-sm font-medium text-slate-700">
					Select date
					<input
						type="date"
						value={date}
						disabled={busy !== null}
						onChange={(event) => void load(event.currentTarget.value)}
						className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 disabled:opacity-60"
					/>
				</label>
				<p aria-live="polite" className="text-sm text-slate-600">
					<strong className="font-semibold text-slate-900">
						{selected.size}
					</strong>{" "}
					Selected Slots / {availabilityHours.length} Total Slots
				</p>
			</div>
			<p className="text-sm text-slate-600">
				Times are in India Standard Time ({availabilityTimeZone}). Select the
				one-hour slots you can work, then save them for this date. Switching
				dates discards unsaved changes. Slots that have started cannot be added. Past dates are read-only.
			</p>
			<ul aria-label="Slot legend" className="flex flex-wrap gap-2 text-xs">
				{(["Selected", "Existing", "Reserved", "Elapsed", "Work done"] as const).map((status) => (
					<li
						key={status}
						className={`rounded-md border px-2 py-1 ${slotColors[status]}`}
					>
						{status}
					</li>
				))}
			</ul>
			<p className="text-xs text-slate-600">
				Reserved slots include both confirmed bookings and bookings waiting for payment.
			</p>
			{busy === "loading" ? <output>Loading availability…</output> : null}
			{error ? (
				<p role="alert" className="text-sm text-rose-700">
					{error}
				</p>
			) : null}
			{isLoaded ? (
				<>
					{!isPastDate && <div className="flex flex-wrap gap-2">
						<Button
							variant="outline"
							size="sm"
							disabled={busy !== null}
							onClick={() => {
								const now = getAvailabilityClock(new Date());
								setClock(now);
								setSelected(
									new Set(
										availabilityHours.filter(
											(hour) =>
												existing.has(hour) ||
												canAddAvailabilityHour(date, hour, now),
										),
									),
								);
							}}
						>
							Select All
						</Button>
						<Button
							variant="outline"
							size="sm"
							disabled={busy !== null}
							onClick={() => {
								setSelected(new Set(reserved));
							}}
						>
							Clear All
						</Button>
					</div>}
					<ul
						aria-label="One-hour slots"
						className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
					>
						{availabilityHours.map((hour) => {
							const active = selected.has(hour);
							const saved = existing.has(hour);
							const isReserved = reserved.has(hour);
							const elapsed = isPastDate || (date === clock?.today && hour < clock.hour);
							const status = completed.has(hour) ? "Work done"
								: elapsed ? "Elapsed"
								: isReserved ? "Reserved"
								: active ? (saved ? "Existing" : "Selected")
								: canAdd(hour) || saved ? "Available" : "Elapsed";
							const detail = status === "Elapsed" && elapsed && isReserved ? "Elapsed · Reserved"
								: !active && saved && !isPastDate && !isReserved && status !== "Work done"
									? (elapsed ? "Elapsed · Will remove" : "Will remove")
									: status;
							return (
								<li key={hour}>
									<button
										type="button"
										aria-pressed={active}
										disabled={
											busy !== null || isPastDate || isReserved || (!active && !saved && !canAdd(hour))
										}
										className={`grid min-h-16 w-full content-center gap-1 rounded-lg border px-2 text-center text-sm font-medium disabled:cursor-not-allowed ${slotColors[status]}`}
										onClick={() => {
											const now = getAvailabilityClock(new Date());
											setClock(now);
											if (
												!active &&
												!saved &&
												!canAddAvailabilityHour(date, hour, now)
											)
												return;
											const next = new Set(selected);
											if (active) next.delete(hour);
											else next.add(hour);
											setSelected(next);
										}}
									>
										<span>
											{hourLabel(hour)} – {hourLabel(hour + 1)}
										</span>
										<span className="text-xs">
											{detail}
										</span>
									</button>
								</li>
							);
						})}
					</ul>
					{!isPastDate && <Button
						isLoading={busy === "saving"}
						disabled={!dirty}
						onClick={() => void save()}
					>
						Save Availability
					</Button>}
					{error === messages["reserved-slot"] && (
						<Button variant="outline" isLoading={busy === "loading"} onClick={() => void load(date)}>
							Reload date
						</Button>
					)}
				</>
			) : error && !busy ? (
				<Button variant="outline" onClick={() => void load(date || undefined)}>
					Retry
				</Button>
			) : null}
		</section>
	);
}

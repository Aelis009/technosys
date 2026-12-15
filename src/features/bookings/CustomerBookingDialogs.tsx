import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "#/components/ui/Button";
import { RatingStarInput } from "#/features/bookings/RatingStars";
import { Modal } from "#/components/ui/Modal";
import { publicBookingReviewsQuery, rescheduleHoursQuery } from "#/features/bookings/booking-queries";
import { useAccountScope } from "#/features/live/live-query";
import { getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { paiseToRupees } from "#/lib/rupees";
import { bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import { cancelCustomerBooking } from "#/server/features/bookings/customer-requests";
import { complainAboutBooking, rescheduleBooking, reviewBooking } from "#/server/features/bookings/booking-visit";

type DialogProps = {
	requestId: string;
	close: () => void;
	refresh: () => Promise<void>;
	notify: (tone: "success" | "error", text: string) => void;
};
const fieldClass = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2";

export function CancelBookingDialog({ requestId, serviceName, charge, close, refresh, notify }: DialogProps & {
	serviceName: string;
	charge: number;
}) {
	const [saving, setSaving] = useState(false);

	async function cancel() {
		if (saving) return;
		setSaving(true);
		try {
			const result = await cancelCustomerBooking({ data: { requestId } });
			if (result === "cancelled") {
				notify("success", "Booking cancelled. The Service Charge was not refunded.");
				close();
			} else {
				notify("error", "This booking can no longer be cancelled. Check its current status.");
			}
		} catch {
			notify("error", "Couldn’t confirm the cancellation. Check your booking before trying again.");
		} finally {
			setSaving(false);
			void refresh().catch(() => {});
		}
	}

	return (
		<Modal open title="Cancel booking?" description={serviceName} onClose={close} size="sm" disableClose={saving}>
			<p className="text-sm text-slate-700">
				If you cancel, the appointment will be released. Your Service Charge of{" "}
				<strong>₹{paiseToRupees(charge)} will not be refunded.</strong>
			</p>
			<div className="mt-5 flex flex-wrap justify-end gap-2">
				<Button variant="outline" onClick={close} disabled={saving}>Keep booking</Button>
				<Button variant="danger" onClick={() => void cancel()} isLoading={saving}>Confirm cancellation</Button>
			</div>
		</Modal>
	);
}

export function BookingComplaintDialog({ requestId, close, refresh, notify }: DialogProps) {
	const [message, setMessage] = useState("");
	const [saving, setSaving] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!message.trim() || saving) return;
		setSaving(true);
		try {
			const result = await complainAboutBooking({ data: { requestId, message } });
			if (result === "unavailable") {
				notify("error", "This booking isn’t eligible for a complaint.");
				return;
			}
			notify("success", result === "saved" ? "Complaint submitted." : "A complaint was already submitted for this booking.");
			close();
			void refresh().catch(() => {});
		} catch {
			notify("error", "The complaint couldn’t be submitted. Try again.");
		} finally {
			setSaving(false);
		}
	}

	return <Modal open title="Report a service issue" onClose={() => { if (!saving) close(); }} closeOnBackdrop={!saving}>
		<form onSubmit={submit} className="space-y-4">
			<p className="text-sm text-slate-600">Tell us what happened. Your complaint is shared privately with Technosys support.</p>
			<label className="block text-sm font-semibold">What went wrong?
				<textarea className={fieldClass} value={message} maxLength={1000} rows={5} required disabled={saving}
					onChange={(event) => setMessage(event.currentTarget.value)} />
			</label>
			<div className="flex justify-end gap-2">
				<Button variant="outline" disabled={saving} onClick={close}>Cancel</Button>
				<Button type="submit" isLoading={saving} disabled={!message.trim()}>Submit complaint</Button>
			</div>
		</form>
	</Modal>;
}

export function RescheduleBookingDialog({ requestId, originalDate, originalHour, close, refresh, notify }: DialogProps & {
	originalDate: string; originalHour: number;
}) {
	const today = getAvailabilityClock(new Date()).today;
	const [date, setDate] = useState(originalDate >= today ? originalDate : today);
	const [hour, setHour] = useState("");
	const [saving, setSaving] = useState(false);
	const scope = useAccountScope();
	const { data, isError, refetch } = useQuery({
		...rescheduleHoursQuery(scope ?? "signed-out", { requestId, date }),
		enabled: Boolean(scope && date && date >= today),
	});
	const hours = data?.ok ? data.hours : [];
	const canSave = Boolean(hour && hours.includes(Number(hour)));

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving || !canSave) return;
		setSaving(true);
		try {
			const result = await rescheduleBooking({ data: { requestId, date, hour: Number(hour), expectedDate: originalDate, expectedHour: originalHour } });
			if (result === "moved") {
				notify("success", "Appointment rescheduled. Your existing payment has been carried forward.");
				close();
				await refresh();
			} else {
				notify("error", result === "unavailable" ? "That slot is no longer available. Your current appointment is unchanged." :
					"Your appointment changed and can’t be moved from this form. Check the current booking.");
				void refetch();
				void refresh();
			}
		} catch {
			notify("error", "Couldn’t confirm the change. Check your booking before trying again.");
			void refresh();
		} finally {
			setSaving(false);
		}
	}

	return <Modal open onClose={close} disableClose={saving} title="Reschedule booking"
		description="Choose another time with the assigned technician. Your current slot stays booked until the change succeeds.">
		<form className="space-y-4" onSubmit={submit}>
			<label className="block text-sm font-semibold">New date (IST)
				<input className={fieldClass} type="date" min={today} value={date} disabled={saving}
					onChange={(event) => { setDate(event.currentTarget.value); setHour(""); }} />
			</label>
			<label className="block text-sm font-semibold">New time slot (IST)
				<select className={fieldClass} value={canSave ? hour : ""} disabled={saving || !hours.length}
					onChange={(event) => setHour(event.currentTarget.value)}>
					<option value="">{date >= today && !data && !isError ? "Checking available slots…" : "Choose a time slot"}</option>
					{hours.map((slot) => <option key={slot} value={slot}>{bookingSlotLabel(slot)}</option>)}
				</select>
			</label>
			{data?.ok && !hours.length && <p role="status" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
				No other slots on this date. Try another date or contact support if you need a replacement.
			</p>}
			{data && !data.ok && <p role="alert" className="text-sm text-red-800">This booking can no longer be rescheduled.</p>}
			{!data && isError && <p role="alert" className="text-sm text-red-800">
				Slots couldn’t be checked. <button type="button" className="underline" onClick={() => void refetch()}>Try again</button>
			</p>}
			<Button type="submit" size="sm" isLoading={saving} disabled={!canSave}>Confirm new time</Button>
		</form>
	</Modal>;
}

export function BookingReviewDialog({ requestId, serviceId, close, refresh, notify }: DialogProps & { serviceId: string }) {
	const [rating, setRating] = useState(0);
	const [comment, setComment] = useState("");
	const [saving, setSaving] = useState(false);
	const client = useQueryClient();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!rating || saving) return;
		setSaving(true);
		try {
			const result = await reviewBooking({ data: { requestId, rating, comment } });
			if (result === "unavailable") {
				notify("error", "This booking isn’t eligible for a review.");
				return;
			}
			notify(result === "saved" ? "success" : "error", result === "saved" ? "Review submitted." : "This booking already has a review.");
			close();
			void client.invalidateQueries({ queryKey: publicBookingReviewsQuery(serviceId).queryKey });
			await refresh();
		} catch {
			notify("error", "The review couldn’t be saved. Try again.");
		} finally {
			setSaving(false);
		}
	}
	return <Modal open onClose={close} disableClose={saving} title="Rate this booking" description="Your rating and optional comment appear on the service page without your name.">
		<form className="space-y-4" onSubmit={submit}>
			<RatingStarInput rating={rating} onChange={setRating} disabled={saving} />
			<label className="block text-sm font-semibold">Comment (optional)
				<textarea className={fieldClass} rows={3} maxLength={1000} value={comment} disabled={saving} onChange={(event) => setComment(event.currentTarget.value)} />
			</label>
			<Button type="submit" size="sm" isLoading={saving} disabled={!rating}>Submit review</Button>
		</form>
	</Modal>;
}

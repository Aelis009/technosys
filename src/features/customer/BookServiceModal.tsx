import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { paiseToRupees } from "#/lib/rupees";
import { bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import {
	getBookingAvailableHours,
	getBookingCoverage,
	getCustomerBookingOptions,
	sendBookingRequest,
} from "#/server/features/bookings/customer-requests";
import type { PublicSubservice } from "#/server/features/service-categories/public";

type Options = Awaited<ReturnType<typeof getCustomerBookingOptions>>;
type Coverage = Awaited<ReturnType<typeof getBookingCoverage>>;
type Notify = (tone: "success" | "error", message: string) => void;
const field = "mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900";

export function BookServiceModal({ categoryId, service, initialAddress, onClose, notify }: {
	categoryId: string;
	service: PublicSubservice;
	initialAddress?: string;
	onClose: () => void;
	notify: Notify;
}) {
	const navigate = useNavigate();
	const [options, setOptions] = useState<Options>();
	const [addressId, setAddress] = useState("");
	const [optionError, setOptionError] = useState(false);
	const [optionAttempt, setOptionAttempt] = useState(0);
	const [coverage, setCoverage] = useState<Coverage>();
	const [hours, setHours] = useState<number[]>();
	const [checkError, setCheckError] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [date, setDate] = useState("");
	const [hour, setHour] = useState("");
	const [sending, setSending] = useState(false);
	const today = getAvailabilityClock(new Date()).today;
	const matchedService = coverage?.find((entry) => entry.id === service.id);
	const charge = matchedService?.charge ?? service.serviceChargePaise;

	useEffect(() => {
		let current = true;
		void getCustomerBookingOptions().then((data) => {
			if (!current) return;
			setOptions(data);
			setAddress(data.addresses.find(({ id }) => id === initialAddress)?.id ?? data.addresses[0]?.id ?? "");
		}).catch(() => { if (current) setOptionError(true); });
		return () => { current = false; };
	}, [initialAddress, optionAttempt]);

	useEffect(() => {
		if (!addressId || !options?.ready) return;
		let current = true;
		void getBookingCoverage({ data: { addressId, categoryId } }).then((data) => {
			if (current) setCoverage(data);
		}).catch(() => { if (current) setCheckError(true); });
		return () => { current = false; };
	}, [addressId, categoryId, options?.ready, attempt]);

	useEffect(() => {
		if (!matchedService || !date || date < today) return;
		let current = true;
		void getBookingAvailableHours({ data: { addressId, categoryId, subcategoryId: service.id, date } }).then((data) => {
			if (current) setHours(data);
		}).catch(() => { if (current) setCheckError(true); });
		return () => { current = false; };
	}, [addressId, categoryId, service.id, date, today, matchedService]);

	function resetChecks() {
		setCoverage(undefined);
		setHours(undefined);
		setHour("");
		setCheckError(false);
	}

	function recheck() {
		resetChecks();
		setAttempt((value) => value + 1);
	}

	const canSend = Boolean(matchedService && date >= today && hour && hours?.includes(Number(hour)));
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (sending || !matchedService || !canSend) return;
		setSending(true);
		try {
			const result = await sendBookingRequest({
				data: { addressId, categoryId, subcategoryId: service.id, date, hour: Number(hour), expectedChargePaise: matchedService.charge },
			});
			if (result.ok) {
				await navigate({ to: "/customer/bookings", search: { sent: !result.reused } });
				return;
			}
			notify("error", {
				profile: "Complete your customer profile before sending a request.",
				address: "This address is no longer available. Reopen the booking and choose another address.",
				price: "The Service Charge changed. Review the updated amount before trying again.",
				unavailable: "No technician is available for this time. Choose another slot.",
				cooldown: "Book Again is still on cooldown. Check your request in My Bookings.",
			}[result.reason]);
			if (result.reason === "price" || result.reason === "unavailable") recheck();
		} catch {
			notify("error", "The request could not be completed. Check My Bookings or try again.");
		} finally {
			setSending(false);
		}
	}

	return (
		<Modal open onClose={onClose} disableClose={sending} title="Book Service" size="lg">
			<form onSubmit={submit} className="space-y-4">
				<div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
					{service.imageUrl && /^https:\/\//i.test(service.imageUrl) && <img src={service.imageUrl} alt="" className="size-14 rounded-lg object-cover" />}
					<div>
						<h3 className="font-semibold">{service.name}</h3>
						<p className="font-semibold text-brand-700">{charge === null ? "Service Charge not configured" : `₹${paiseToRupees(charge)}`}</p>
					</div>
				</div>
				{!options && (optionError ? (
					<p role="alert" className="text-sm text-rose-700">Saved addresses couldn’t be loaded. <button type="button" className="underline" onClick={() => {
						setOptionError(false);
						setOptionAttempt((value) => value + 1);
					}}>Try again</button></p>
				) : <p role="status" className="text-sm text-slate-600">Loading saved addresses…</p>)}
				{options && !options.ready && (
					<p className="text-sm text-slate-700">
						A saved service address, name, verified mobile and verified email are needed to book.{" "}
						<Link to="/customer/profile" className="font-medium text-brand-700 underline">Update your profile</Link>
					</p>
				)}
				{options?.ready && <fieldset disabled={sending} className="space-y-4">
					<label className="block text-sm font-semibold">
						Service address
						<select className={field} value={addressId} onChange={(event) => { setAddress(event.currentTarget.value); resetChecks(); }}>
							{options.addresses.map((address) => (
								<option key={address.id} value={address.id}>{[address.label, address.addressLine || address.street, address.city, address.pincode].filter(Boolean).join(", ")}</option>
							))}
						</select>
					</label>
					{!coverage && !checkError && <p role="status" className="text-sm text-slate-600">Checking coverage…</p>}
					{coverage && !matchedService && <p role="status" className="text-sm text-slate-700">No provider found for this service in your area. Choose another saved address to check coverage.</p>}
					{matchedService && (
						<div className="grid gap-3 sm:grid-cols-2">
							<label className="text-sm font-semibold">
								Select date (IST)
								<input type="date" min={today} value={date} className={field} onChange={(event) => {
									setDate(event.currentTarget.value); setHour(""); setHours(undefined); setCheckError(false);
								}} />
							</label>
							<label className="text-sm font-semibold">
								Time slot (IST)
								<select className={field} value={hour} disabled={!hours?.length} onChange={(event) => setHour(event.currentTarget.value)}>
									<option value="">{date && date >= today && !hours && !checkError ? "Checking slots…" : "Choose a time slot"}</option>
									{hours?.map((slot) => <option value={slot} key={slot}>{bookingSlotLabel(slot)}</option>)}
								</select>
							</label>
						</div>
					)}
					{date && date < today && <p role="status" className="text-sm text-slate-700">Choose today or a later date.</p>}
					{hours?.length === 0 && <p role="status" className="text-sm text-slate-700">No technician available for this time. Choose another date.</p>}
					{checkError && <p role="alert" className="text-sm text-rose-700">Availability couldn’t be checked. <button type="button" className="underline" onClick={recheck}>Try again</button></p>}
				</fieldset>}
				<div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
					<div className="text-sm">
						<p className="font-semibold">Service Charge{charge !== null ? `: ₹${paiseToRupees(charge)}` : ""}</p>
						<p className="mt-1 text-slate-600">Pay only after a technician accepts.</p>
					</div>
					<Button type="submit" isLoading={sending} disabled={!canSend}>Send Request</Button>
				</div>
			</form>
		</Modal>
	);
}

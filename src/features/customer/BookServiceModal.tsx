import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CircleAlert, Pencil, Plus } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { CustomerAddressForm, customerAddressDraft, emptyCustomerAddress, type CustomerAddressDraft } from "#/features/auth/CustomerAddressForm";
import { bookingCoverageQuery, bookingHoursQuery, bookingOptionsQuery, customerBookingsQuery } from "#/features/bookings/booking-queries";
import { formatBookingAddress } from "#/features/bookings/booking-address";
import { useAccountScope } from "#/features/live/live-query";
import { getAvailabilityClock } from "#/features/technician/availabilitySchedule";
import { paiseToRupees } from "#/lib/rupees";
import { bookingSlotLabel } from "#/server/features/bookings/customer-requests-model";
import { sendBookingRequest } from "#/server/features/bookings/customer-requests";
import { saveCustomerAddress } from "#/server/features/customer/address-functions";
import type { PublicSubservice } from "#/server/features/service-categories/public";

type Notify = (tone: "success" | "error", message: string) => void;
const field = "mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900";

function BookingAlert({ children }: { children: ReactNode }) {
	return (
		<div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800">
			<CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-700" />
			<div className="min-w-0">{children}</div>
		</div>
	);
}

export function BookServiceModal({ categoryId, service, initialAddress, onClose, notify }: {
	categoryId: string;
	service: PublicSubservice;
	initialAddress?: string;
	onClose: () => void;
	notify: Notify;
}) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const scope = useAccountScope();
	const account = scope ?? "signed-out";
	const optionsQuery = useQuery({ ...bookingOptionsQuery(account), enabled: Boolean(scope) });
	const options = optionsQuery.data;
	const [address, setAddress] = useState<string>();
	const selectedAddress = address === undefined
		? options?.addresses.find(({ id }) => id === initialAddress) ?? options?.addresses[0]
		: options?.addresses.find(({ id }) => id === address);
	const addressId = selectedAddress?.id ?? "";
	const [draft, setDraft] = useState<CustomerAddressDraft>();
	const [savingAddress, setSavingAddress] = useState(false);
	const [addressesNeedRefresh, setAddressesNeedRefresh] = useState(false);
	const [addressRevision, setAddressRevision] = useState<number>();
	const [date, setDate] = useState("");
	const [slot, setSlot] = useState<{ addressId: string; hour: string }>();
	const [slotUnavailable, setSlotUnavailable] = useState(false);
	const [sending, setSending] = useState(false);
	const [requestError, setRequestError] = useState("");
	const today = getAvailabilityClock(new Date()).today;
	const coverageQuery = useQuery({
		...bookingCoverageQuery(account, { addressId, categoryId }, selectedAddress?.pincode, addressRevision),
		enabled: Boolean(scope && addressId && options?.ready && !addressesNeedRefresh),
	});
	const coverage = coverageQuery.data;
	const matchedService = coverage?.find((entry) => entry.id === service.id);
	const canCheckHours = Boolean(scope && !addressesNeedRefresh && matchedService && date && date >= today);
	const hoursQuery = useQuery({
		...bookingHoursQuery(account, { addressId, categoryId, subcategoryId: service.id, date }, selectedAddress?.pincode, addressRevision),
		enabled: canCheckHours,
	});
	const hours = canCheckHours ? hoursQuery.data : undefined;
	const desiredHour = slot?.addressId === addressId ? slot.hour : undefined;
	const hour = desiredHour && hours?.includes(Number(desiredHour)) ? desiredHour : "";
	const checkError = (!coverage && coverageQuery.isError) || (canCheckHours && !hours && hoursQuery.isError);
	const charge = matchedService?.charge ?? service.serviceChargePaise;

	useEffect(() => {
		if (desiredHour && ((coverage && !matchedService) || (hours && !hour))) {
			setSlot(undefined);
			setSlotUnavailable(true);
		}
	}, [desiredHour, coverage, matchedService, hours, hour]);

	function recheck() {
		void coverageQuery.refetch();
		if (canCheckHours) void hoursQuery.refetch();
	}

	const canSend = Boolean(options?.ready && matchedService && date >= today && hour && hours?.includes(Number(hour)));

	function selectAddress(id: string, keepSlot = false) {
		setAddress(id);
		setAddressRevision(Date.now());
		setRequestError("");
		setSlotUnavailable(false);
		if (!keepSlot) setSlot(undefined);
	}

	async function reloadAddresses() {
		const result = await optionsQuery.refetch();
		setAddressesNeedRefresh(result.isError);
	}

	async function saveAddress(values: CustomerAddressDraft) {
		if (sending || savingAddress) return;
		setSavingAddress(true);
		try {
			const { id } = await saveCustomerAddress({ data: values });
			await reloadAddresses();
			selectAddress(id, addressId === id && selectedAddress?.pincode === values.pincode);
			setDraft(undefined);
			notify("success", "Address saved.");
		} catch {
			notify("error", "Unable to save your address. Try again.");
		} finally {
			setSavingAddress(false);
		}
	}

	function reportRequestError(message: string) {
		setRequestError(message);
		notify("error", message);
	}

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (sending || !matchedService || !canSend) return;
		setRequestError("");
		setSending(true);
		try {
			const result = await sendBookingRequest({
				data: { addressId, categoryId, subcategoryId: service.id, date, hour: Number(hour), expectedChargePaise: matchedService.charge },
			});
			if (result.ok) {
				void queryClient.invalidateQueries({ queryKey: customerBookingsQuery(account).queryKey });
				await navigate({ to: "/customer/bookings", search: { sent: !result.reused } });
				return;
			}
			reportRequestError({
				profile: "Complete your customer profile before sending a request.",
				address: "This address is no longer available. Reopen the booking and choose another address.",
				price: "The Service Charge changed. Review the updated amount before trying again.",
				unavailable: "No technician is available for this time. Choose another slot.",
				cooldown: "Book Again is still on cooldown. Check your request in My Bookings.",
			}[result.reason]);
			if (result.reason === "price" || result.reason === "unavailable") recheck();
		} catch {
			reportRequestError("The request could not be completed. Check My Bookings or try again.");
		} finally {
			setSending(false);
		}
	}

	const bookingForm = (
		<form onSubmit={submit} className="space-y-4">
				<div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
					{service.imageUrl && /^https:\/\//i.test(service.imageUrl) && <img src={service.imageUrl} alt="" className="size-14 rounded-lg object-cover" />}
					<div>
						<h3 className="font-semibold">{service.name}</h3>
						{charge === null ? <BookingAlert>Service Charge not configured.</BookingAlert> : (
							<p className="font-semibold text-brand-700">₹{paiseToRupees(charge)}</p>
						)}
					</div>
				</div>
				{!options && (optionsQuery.isError ? (
					<BookingAlert>Saved addresses couldn’t be loaded. <button type="button" className="underline" onClick={() => void optionsQuery.refetch()}>Try again</button></BookingAlert>
				) : <p role="status" className="text-sm text-slate-600">Loading saved addresses…</p>)}
				{addressesNeedRefresh && (
					<BookingAlert>
						Your address was saved, but the list couldn’t be refreshed.{" "}
						<button type="button" className="underline" disabled={optionsQuery.isFetching} onClick={() => void reloadAddresses()}>
							{optionsQuery.isFetching ? "Refreshing addresses…" : "Try again"}
						</button>
					</BookingAlert>
				)}
				{options && !options.contactReady && (
					<BookingAlert>
						A name, verified mobile and verified email are needed to book.{" "}
						<Link to="/customer/profile" className="font-semibold underline">Update your profile</Link>
					</BookingAlert>
				)}
				{options && !addressesNeedRefresh && <fieldset disabled={sending} className="min-w-0 space-y-4">
					<div className="space-y-2">
						{options.addresses.length ? (
							<label className="block text-sm font-semibold">
								Service address
								<select className={field} value={addressId} onChange={(event) => selectAddress(event.currentTarget.value)}>
									{!addressId && <option value="" disabled>Choose a saved address</option>}
									{options.addresses.map((address) => (
										<option key={address.id} value={address.id}>{address.label}: {formatBookingAddress(address)}</option>
									))}
								</select>
							</label>
						) : <p className="text-sm text-slate-600">Add a service address to check coverage.</p>}
						<div className="flex flex-wrap gap-2">
							<Button size="sm" variant="outline" leftIcon={<Plus aria-hidden="true" className="size-4" />}
								onClick={() => setDraft(emptyCustomerAddress)}>Add New Address</Button>
							{selectedAddress && (
								<Button size="sm" variant="outline" leftIcon={<Pencil aria-hidden="true" className="size-4" />}
									onClick={() => setDraft(customerAddressDraft(selectedAddress))}>Edit Address</Button>
							)}
						</div>
					</div>
					{options.ready && addressId && <>
					{!coverage && !checkError && <p role="status" className="text-sm text-slate-600">Checking coverage…</p>}
					{coverage && !matchedService && <BookingAlert>No provider found for this service in your area. Choose or add another address to check coverage.</BookingAlert>}
					{matchedService && (
						<div className="grid gap-3 sm:grid-cols-2">
							<label className="text-sm font-semibold">
								Select date (IST)
								<input type="date" min={today} value={date} className={field} onChange={(event) => {
									setDate(event.currentTarget.value); setSlot(undefined); setSlotUnavailable(false); setRequestError("");
								}} />
							</label>
							<label className="text-sm font-semibold">
								Time slot (IST)
								<select className={field} value={hour} disabled={!hours?.length} onChange={(event) => {
									setSlot({ addressId, hour: event.currentTarget.value }); setSlotUnavailable(false); setRequestError("");
								}}>
									<option value="">{date && date >= today && !hours && !checkError ? "Checking slots…" : "Choose a time slot"}</option>
									{hours?.map((slot) => <option value={slot} key={slot}>{bookingSlotLabel(slot)}</option>)}
								</select>
							</label>
						</div>
					)}
					{date && date < today && <BookingAlert>Choose today or a later date.</BookingAlert>}
					{slotUnavailable && matchedService && !!hours?.length && <BookingAlert>Your selected time is no longer available. Choose another slot.</BookingAlert>}
					{hours?.length === 0 && <BookingAlert>No technician available for this time. Choose another date.</BookingAlert>}
					{checkError && <BookingAlert>Availability couldn’t be checked. <button type="button" className="underline" onClick={recheck}>Try again</button></BookingAlert>}
					</>}
				</fieldset>}
				{requestError && <BookingAlert>{requestError}</BookingAlert>}
				<div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
					<div className="text-sm">
						<p className="font-semibold">Service Charge{charge !== null ? `: ₹${paiseToRupees(charge)}` : ""}</p>
						<p className="mt-1 text-slate-600">Pay only after a technician accepts.</p>
					</div>
					<Button type="submit" isLoading={sending} disabled={!canSend}>Send Request</Button>
				</div>
		</form>
	);

	return (
		<Modal
			open
			onClose={draft ? () => setDraft(undefined) : onClose}
			disableClose={sending || savingAddress}
			title={draft ? (draft.id ? "Edit Address" : "Add New Address") : "Book Service"}
			size="lg"
		>
			{draft ? (
				<CustomerAddressForm
					draft={draft}
					onChange={setDraft}
					onSave={(values) => void saveAddress(values)}
					onCancel={() => setDraft(undefined)}
					saving={savingAddress}
					cancelLabel="Back to booking"
				/>
			) : bookingForm}
		</Modal>
	);
}

import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { Button, FormField, TextInput } from "#/components/ui";
import { reverseGeocodeCustomerPin } from "#/server/features/customer/address-lookup";
import { customerAddressSchema } from "#/server/features/customer/address-model";
import type { AddressLookup } from "#/server/features/technician/addressLookup";
import { AddressMapPicker, type AddressPin } from "./AddressMapPicker";
import { type MapAddressField, mergeCustomerPin } from "./customer-map";

export type CustomerAddressDraft = typeof emptyCustomerAddress & { id?: string };
export const emptyCustomerAddress = {
	label: "", addressLine: "", area: "", city: "", state: "", pincode: "",
	latitude: "", longitude: "", isDefault: false,
};

type SavedAddress = Omit<CustomerAddressDraft, "area" | "latitude" | "longitude"> & {
	street: string | null;
	area: string | null;
	latitude: string | null;
	longitude: string | null;
};

export function customerAddressDraft(address: SavedAddress): CustomerAddressDraft {
	return {
		id: address.id,
		label: address.label,
		addressLine: address.addressLine.trim() || address.street || "",
		area: address.area ?? "",
		city: address.city,
		state: address.state,
		pincode: address.pincode,
		latitude: address.latitude ?? "",
		longitude: address.longitude ?? "",
		isDefault: address.isDefault,
	};
}

export function CustomerAddressForm({ draft, onChange, onSave, onCancel, saving, defaultBusy, cancelLabel = "Cancel" }: {
	draft: CustomerAddressDraft;
	onChange: (draft: CustomerAddressDraft) => void;
	onSave: (draft: CustomerAddressDraft) => void;
	onCancel: () => void;
	saving: boolean;
	defaultBusy?: boolean;
	cancelLabel?: string;
}) {
	const id = useId();
	const reverseGeocode = useServerFn(reverseGeocodeCustomerPin);
	const lookupPin = useCallback((pin: AddressPin) => reverseGeocode({ data: pin }), [reverseGeocode]);
	const [error, setError] = useState("");
	const [mapFeedback, setMapFeedback] = useState("");
	const manualFields = useRef(new Set<MapAddressField>(draft.addressLine.trim() ? ["addressLine"] : []));
	const { latitude, longitude } = draft;
	const pin = useMemo(() => latitude !== "" && longitude !== ""
		? { lat: Number(latitude), lon: Number(longitude) } : null, [latitude, longitude]);

	function selectPin(next: AddressPin | null, result?: AddressLookup) {
		const updated = mergeCustomerPin(draft, next, result, manualFields.current);
		onChange(updated);
		setError("");
		setMapFeedback(next
			? result?.status === "found"
				? updated.area ? "Check the updated address and fill in any missing details."
					: "The map couldn’t identify an area. Enter your area or locality manually."
				: "No address suggestions were available. Enter the address manually."
			: "");
	}

	const saveDisabled = Boolean(draft.isDefault && defaultBusy);
	return (
		<form className="space-y-4" onSubmit={(event) => {
			event.preventDefault();
			if (saving || saveDisabled) return;
			const parsed = customerAddressSchema.safeParse(draft);
			if (!parsed.success) {
				setError(parsed.error.issues[0]?.message || "Check the address details.");
				return;
			}
			setError("");
			onSave(parsed.data);
		}}>
			{error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
			<fieldset disabled={saving} className="min-w-0 space-y-4">
				<div className="grid gap-4 sm:grid-cols-2">
					{([
						["label", "Label", 50],
						["addressLine", "Address line", 550],
						["area", "Area", 150],
						["city", "City", 100],
						["state", "State", 100],
						["pincode", "PIN", 6],
					] as const).map(([key, label, maxLength]) => (
						<FormField key={key} id={`${id}-${key}`} label={label} required
							className={key === "addressLine" ? "sm:col-span-2" : ""}>
							<TextInput id={`${id}-${key}`} value={draft[key]} maxLength={maxLength} required
								inputMode={key === "pincode" ? "numeric" : undefined} pattern={key === "pincode" ? "[1-9][0-9]{5}" : undefined}
								onChange={(event) => {
									if (key !== "label") manualFields.current.add(key);
									onChange({ ...draft, [key]: event.currentTarget.value });
								}} />
						</FormField>
					))}
				</div>
				<div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-4">
					<AddressMapPicker value={pin} onChange={selectPin} lookupPin={lookupPin} disabled={saving}
						description="Place a pin to preview the address. Confirming updates map-filled fields and keeps your manual edits." />
					<output className="text-sm text-slate-600">
						{pin ? `Map pin selected. ${mapFeedback}` : "Map pin optional. You can enter the address manually."}
					</output>
				</div>
				<label className="flex items-center gap-2 text-sm font-medium text-slate-700">
					<input type="checkbox" checked={draft.isDefault} onChange={(event) => onChange({ ...draft, isDefault: event.currentTarget.checked })} />
					Set as default address
				</label>
			</fieldset>
			<div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
				<Button variant="outline" disabled={saving} onClick={onCancel}>{cancelLabel}</Button>
				<Button type="submit" disabled={saveDisabled} isLoading={saving} leftIcon={<Check aria-hidden="true" className="size-4" />}>
					Save address
				</Button>
			</div>
		</form>
	);
}

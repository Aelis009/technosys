import type { AddressLookup } from "#/server/features/technician/addressLookup";
import type { AddressPin } from "./AddressMapPicker";

type AddressForm = { addressLine: string; area: string; city: string; state: string; pincode: string; latitude: string; longitude: string };

/** A suggestion never replaces text the customer has already entered. */
export function mergeCustomerPin<T extends AddressForm>(current: T, pin: AddressPin | null, result?: AddressLookup): T {
	const updated = { ...current, latitude: pin ? pin.lat.toFixed(7) : "", longitude: pin ? pin.lon.toFixed(7) : "" };
	if (pin && result?.status === "found") {
		const address = result.address;
		const suggestions = { addressLine: [address.houseNumber, address.street].filter(Boolean).join(" "), area: address.area, city: address.city, state: address.state, pincode: address.pincode };
		for (const key of Object.keys(suggestions) as Array<keyof typeof suggestions>) {
			if (!updated[key].trim() && suggestions[key]) updated[key] = suggestions[key];
		}
	}
	return updated;
}

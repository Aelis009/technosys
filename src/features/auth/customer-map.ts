import type { AddressLookup } from "#/server/features/technician/addressLookup";
import type { AddressPin } from "./AddressMapPicker";

type AddressForm = { addressLine: string; area: string; city: string; state: string; pincode: string; latitude: string; longitude: string };
export type MapAddressField = Exclude<keyof AddressForm, "latitude" | "longitude">;

/** A moved pin replaces old suggestions, but never overwrites manual edits. */
export function mergeCustomerPin<T extends AddressForm>(
	current: T, pin: AddressPin | null, result: AddressLookup | undefined,
	manualFields: ReadonlySet<MapAddressField>,
): T {
	const updated = { ...current, latitude: pin ? pin.lat.toFixed(7) : "", longitude: pin ? pin.lon.toFixed(7) : "" };
	if (!pin) return updated;
	const moved = current.latitude === "" || current.longitude === ""
		|| Number(current.latitude) !== Number(updated.latitude) || Number(current.longitude) !== Number(updated.longitude);
	const address = result?.status === "found" ? result.address : undefined;
	const suggestions = {
		addressLine: [address?.houseNumber, address?.street].filter(Boolean).join(" "),
		area: address?.area ?? "",
		city: address?.city ?? "",
		state: address?.state ?? "",
		pincode: address?.pincode ?? "",
	};
	for (const key of Object.keys(suggestions) as MapAddressField[]) {
		if (!current[key].trim() || (moved && !manualFields.has(key))) {
			updated[key] = suggestions[key];
		}
	}
	return updated;
}

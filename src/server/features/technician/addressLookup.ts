import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

export const addressFields = {
	houseNumber: 100,
	street: 255,
	area: 150,
	city: 100,
	state: 100,
	pincode: 6,
} as const;

export type AddressFields = Record<keyof typeof addressFields, string>;
export type AddressLookup =
	| { status: "not-configured" | "unavailable" }
	| { status: "found"; address: AddressFields; displayName: string };

const pinSchema = z
	.object({
		lat: z.number().min(-90).max(90),
		lon: z.number().min(-180).max(180),
	})
	.strict();

export function mapAddress(value: unknown, displayName = ""): AddressFields {
	const address = z.record(z.string(), z.unknown()).safeParse(value).data;
	function first(maxLength: number, ...keys: string[]) {
		for (const key of keys) {
			const value = address?.[key];
			if (typeof value === "string" && value.trim())
				return value.trim().slice(0, maxLength);
		}
		return "";
	}
	const parts = displayName.split(",").map((part) => part.trim()).filter(Boolean);
	const state = first(addressFields.state, "state", "state_name", "province");
	const normalize = (value: string) => value.trim().toLowerCase();
	const stateIndex = state ? parts.map(normalize).lastIndexOf(normalize(state)) : -1;
	const district = first(addressFields.city, "state_district", "district", "county");
	const localityBeforeState = parts[stateIndex - 1];
	const administrative = /\b(?:district|county|taluk|taluka|tehsil|subdistrict|block)\b/i;

	const postalLocality = district && localityBeforeState &&
		normalize(district) === normalize(localityBeforeState) &&
		!administrative.test(district)
		? localityBeforeState : "";
	const settlement = first(addressFields.city, "town", "town_name", "postal_town", "village", "village_name", "hamlet");
	const municipality = first(addressFields.city, "municipality", "municipality_name");
	const city = first(addressFields.city, "city", "city_name") || settlement
		|| (administrative.test(municipality) ? "" : municipality) || postalLocality;
	const postalCode = first(32, "postcode", "postal_code");
	const labelPin = stateIndex >= 0 ? parts[stateIndex + 1] : "";
	const pincode = /^[1-9]\d{5}$/.test(postalCode)
		? postalCode
		: /^[1-9]\d{5}$/.test(labelPin ?? "") ? labelPin : "";
	const street = first(addressFields.street, "road", "pedestrian", "residential");
	const neighbourhood = first(
		addressFields.area,
		"suburb",
		"neighbourhood",
		"neighborhood",
		"city_block",
		"quarter",
		"city_district",
		"locality",
		"area",
		"isolated_dwelling",
		"village",
		"hamlet",
	);
	// Town/rural matches often omit neighbourhood keys. Only use the relevant
	// portion of the provider's label, before the known city/district and state.
	const localityIndex = parts.findIndex((part, index) =>
		index < stateIndex && [city, district].some((name) => name && normalize(name) === normalize(part)));
	const locality = localityIndex > 0 ? parts.slice(0, localityIndex).reverse().find((part) =>
		/\p{L}/u.test(part) && !administrative.test(part) && normalize(part) !== normalize(street)
		&& !/\b(?:road|street|highway|lane|bypass)\b/i.test(part)) : "";
	return {
		houseNumber: first(addressFields.houseNumber, "house_number"),
		street,
		area: (neighbourhood || locality || settlement || "").slice(0, addressFields.area),
		city,
		state,
		pincode,
	};
}

export async function lookupAddress(
	endpoint: string | undefined,
	pin: z.infer<typeof pinSchema>,
	request = fetch,
): Promise<AddressLookup> {
	if (!endpoint?.trim()) return { status: "not-configured" as const };
	try {
		const url = new URL(endpoint);
		const localHttp =
			url.protocol === "http:" &&
			["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		if (
			(!localHttp && url.protocol !== "https:") ||
			url.username ||
			url.password
		)
			return { status: "unavailable" as const };
		url.searchParams.set("format", "jsonv2");
		url.searchParams.set("addressdetails", "1");
		url.searchParams.set("lat", pin.lat.toFixed(7));
		url.searchParams.set("lon", pin.lon.toFixed(7));
		const response = await request(url, {
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(3_500),
			headers: {
				Accept: "application/json",
				"User-Agent": "Technosys address picker",
			},
		});
		if (!response.ok) return { status: "unavailable" as const };
		const result = z
			.object({ address: z.unknown(), display_name: z.string().optional() })
			.safeParse(await response.json());
		if (!result.success) return { status: "unavailable" as const };
		const displayName = result.data.display_name?.trim().slice(0, 600) ?? "";
		const address = mapAddress(result.data.address, displayName);
		return displayName || Object.values(address).some(Boolean)
			? { status: "found" as const, address, displayName }
			: { status: "unavailable" as const };
	} catch {
		return { status: "unavailable" as const };
	}
}

export const reverseGeocodeTechnicianPin = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => pinSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		const { getServerEnv } = await import("../../env.ts");
		setResponseHeader("Cache-Control", "private, no-store");
		return lookupAddress(getServerEnv().REVERSE_GEOCODER_URL, data);
	});

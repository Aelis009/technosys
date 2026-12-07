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
	const district = first(addressFields.city, "state_district", "district");
	const localityBeforeState = parts[stateIndex - 1];
	// Only use a district as a postal locality suggestion when the provider
	// independently lists the same bare name immediately before its state.
	const postalLocality = district && localityBeforeState &&
		normalize(district) === normalize(localityBeforeState) &&
		!/\b(?:district|county|taluk|taluka|tehsil)\b/i.test(district)
		? localityBeforeState : "";
	const city = first(addressFields.city, "city", "city_name", "town", "town_name", "postal_town", "municipality", "municipality_name", "village", "village_name", "hamlet") || postalLocality;
	const postalCode = first(32, "postcode", "postal_code");
	const labelPin = stateIndex >= 0 ? parts[stateIndex + 1] : "";
	const pincode = /^[1-9]\d{5}$/.test(postalCode)
		? postalCode
		: /^[1-9]\d{5}$/.test(labelPin ?? "") ? labelPin : "";
	const area = first(
		addressFields.area,
		"suburb",
		"neighbourhood",
		"city_block",
		"quarter",
		"city_district",
		"village",
		"hamlet",
	);
	return {
		houseNumber: first(addressFields.houseNumber, "house_number"),
		street: first(addressFields.street, "road", "pedestrian", "residential"),
		area: area.toLowerCase() === city.toLowerCase() ? "" : area,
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

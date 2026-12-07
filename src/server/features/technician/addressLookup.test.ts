import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupAddress, mapAddress } from "./addressLookup.ts";

test("provider fields determine suggestions without locality-specific assumptions", () => {
	assert.deepEqual(mapAddress({
		house_number: " 12 ", road: " Lake Road ", suburb: "Kothrud",
		city: "Pune", town: "Other", state: "Maharashtra", postcode: "411038",
	}), { houseNumber: "12", street: "Lake Road", area: "Kothrud", city: "Pune", state: "Maharashtra", pincode: "411038" });
	assert.deepEqual(mapAddress({
		town: "Kamrej", state_district: "Surat", neighbourhood: "Central",
		state: "Gujarat", postcode: "394185",
	}), { houseNumber: "", street: "", area: "Central", city: "Kamrej", state: "Gujarat", pincode: "394185" });
	assert.deepEqual(mapAddress({ village: "Laskana", district: "Surat", postcode: "invalid" }),
		{ houseNumber: "", street: "", area: "", city: "Laskana", state: "", pincode: "" });
	assert.deepEqual(mapAddress({ district: "Some District", country: "India" }),
		{ houseNumber: "", street: "", area: "", city: "", state: "", pincode: "" });
	assert.equal(mapAddress({ postal_town: "Example Town", county: "Example County" }).city, "Example Town");
	assert.equal(mapAddress({ city_name: "Example City" }).city, "Example City");
	assert.equal(mapAddress({ suburb: "Example Place", county: "Example County" }).city, "");
});

test("structured state and matching provider label supply separate postal locality and PIN", () => {
	const address = { county: "Example Taluka", state_district: "Example City", state: "Example State" };
	const mapped = mapAddress(address, "Example Taluka, Example City, Example State, 395101, India");
	assert.equal(mapped.city, "Example City");
	assert.equal(mapped.state, "Example State");
	assert.equal(mapped.pincode, "395101");
	assert.equal(mapAddress(address, "Example Taluka, Example State, 395101, India").city, "");
	assert.equal(mapAddress({ city: "Explicit City", ...address }, "Example City, Example State, 395101").city, "Explicit City");
});

test("lookup uses only the configured provider and safely handles missing or failed results", async () => {
	const pin = { lat: 18.52, lon: 73.85 };
	assert.deepEqual(await lookupAddress(undefined, pin), { status: "not-configured" });
	assert.deepEqual(await lookupAddress("https://example.invalid/reverse", pin, async (input) => {
		const url = new URL(String(input));
		assert.equal(url.searchParams.get("lat"), "18.5200000");
		assert.equal(url.searchParams.get("lon"), "73.8500000");
		return Response.json({ display_name: "Pune", address: { city: "Pune", postcode: "411001" } });
	}), { status: "found", displayName: "Pune", address: { houseNumber: "", street: "", area: "", city: "Pune", state: "", pincode: "411001" } });
	assert.deepEqual(await lookupAddress("https://example.invalid/reverse", pin, async () => { throw new Error("offline"); }), { status: "unavailable" });
});

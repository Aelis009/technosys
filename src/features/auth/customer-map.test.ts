import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCustomerPin } from "./customer-map.ts";

test("pin suggestions only fill blank fields and preserve manual edits", () => {
	const form = { addressLine: "My house", area: "", city: "My city", state: "", pincode: "", latitude: "", longitude: "" };
	const result = { status: "found" as const, displayName: "Test", address: { houseNumber: "12", street: "Test Road", area: "Area", city: "Other city", state: "Gujarat", pincode: "395001" } };
	const updated = mergeCustomerPin(form, { lat: 21.17, lon: 72.83 }, result);
	assert.equal(updated.addressLine, "My house");
	assert.equal(updated.city, "My city");
	assert.equal(updated.area, "Area");
	assert.equal(updated.latitude, "21.1700000");
	assert.equal(updated.longitude, "72.8300000");
	const latestEdit = { ...updated, area: "Hand edited" };
	assert.equal(mergeCustomerPin(latestEdit, { lat: 21.18, lon: 72.84 }, result).area, "Hand edited");
	assert.deepEqual(mergeCustomerPin(latestEdit, null), { ...latestEdit, latitude: "", longitude: "" });
	assert.equal(mergeCustomerPin(latestEdit, { lat: 21.1, lon: 72.8 }, { status: "unavailable" }).area, "Hand edited");
});

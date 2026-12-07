import assert from "node:assert/strict";
import { test } from "node:test";
import { technicianBasicDetailsSchema } from "./profileModel.ts";

const details = {
	name: "  Jane Doe  ", gender: "other", dateOfBirth: "1990-01-01",
	addressLine: "1 Main Road", area: "Central", city: "Surat",
	state: "Gujarat", pincode: "395001",
};

test("basic profile validation normalizes names and accepts optional demographics", () => {
	assert.equal(technicianBasicDetailsSchema.parse(details).name, "Jane Doe");
	assert.equal(technicianBasicDetailsSchema.safeParse({ ...details, gender: "", dateOfBirth: "" }).success, true);
});

test("basic profile rejects invalid fields and unexpected owner or status", () => {
	for (const change of [
		{ name: " " }, { gender: "unknown" }, { dateOfBirth: "9999-01-01" },
		{ dateOfBirth: "2020-02-31" }, { addressLine: "" }, { area: " " },
		{ pincode: "000000" }, { userId: "another-owner" }, { activeStatus: "active" },
	]) assert.equal(technicianBasicDetailsSchema.safeParse({ ...details, ...change }).success, false);
});

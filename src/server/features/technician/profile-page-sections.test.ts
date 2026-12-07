import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProfileSections } from "./profile-page-sections.ts";

test("profile sections retain order and independently recover from failures", async () => {
	const result = await loadProfileSections(true, {
		profile: async () => ({ name: "Owner" }),
		categories: async () => ["Electrical"],
		bank: async () => { throw new Error("bank unavailable"); },
		identities: async () => ["identity"],
		services: async () => ({ eligible: true }),
	});
	assert.deepEqual(result, [{ name: "Owner" }, ["Electrical"], null, ["identity"], { eligible: true }]);
});

test("ineligible profiles do not query categories and other sections remain available", async () => {
	let categoriesRead = false;
	const result = await loadProfileSections(false, {
		profile: async () => "profile",
		categories: async () => { categoriesRead = true; return []; },
		bank: async () => "bank",
		identities: async () => "identities",
		services: async () => "services",
	});
	assert.equal(categoriesRead, false);
	assert.deepEqual(result, ["profile", null, "bank", "identities", "services"]);
});

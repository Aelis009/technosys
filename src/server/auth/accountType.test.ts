import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveRoles } from "./accountType.ts";

test("incompatible role assignments never grant cross-account access", () => {
	assert.deepEqual(
		effectiveRoles("customer", ["customer", "admin", "technician"]),
		["customer"],
	);
	assert.deepEqual(effectiveRoles("customer", ["admin", "technician"]), []);
	assert.deepEqual(effectiveRoles("technician", ["admin", "technician"]), [
		"technician",
	]);
	assert.deepEqual(effectiveRoles("admin", ["customer", "admin"]), ["admin"]);
});

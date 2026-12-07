import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { requestSchema, decisionSchema } from "./service-requests.ts";

const id = "813d9a42-07f4-4519-9cde-97de9d511870";

test("request input accepts only a category, never a client-supplied owner", () => {
	assert.equal(requestSchema.safeParse({ categoryId: id }).success, true);
	assert.equal(requestSchema.safeParse({ categoryId: id, technicianId: id }).success, false);
	assert.equal(requestSchema.safeParse({ categoryId: "invalid" }).success, false);
});

test("review validation requires target ids and a nonblank rejection reason", () => {
	const base = { technicianId: id, requestId: id };
	assert.equal(decisionSchema.safeParse({ ...base, decision: "rejected", reason: "  " }).success, false);
	assert.equal(decisionSchema.parse({ ...base, decision: "rejected", reason: "  incomplete  " }).reason, "incomplete");
	assert.equal(decisionSchema.safeParse({ ...base, decision: "approved", reason: "" }).success, true);
	assert.equal(decisionSchema.safeParse({ ...base, decision: "pending", reason: "" }).success, false);
	assert.equal(decisionSchema.safeParse({ ...base, requestId: "bad", decision: "approved", reason: "" }).success, false);
});

test("generated migration is additive and constrains pending and reviewed states", () => {
	const migration = readFileSync(new URL("../../../../drizzle/0013_technician_service_requests.sql", import.meta.url), "utf8");
	assert.match(migration, /CREATE UNIQUE INDEX "technician_service_requests_pending_unique".*WHERE "technician_service_requests"\."status" = 'pending'/);
	assert.match(migration, /length\(trim\("technician_service_requests"\."rejection_reason"\)\) > 0/);
	assert.match(migration, /"reviewed_by" IS NOT NULL AND "technician_service_requests"\."reviewed_at" IS NOT NULL/);
	assert.doesNotMatch(migration, /(?:DELETE FROM|UPDATE|DROP TABLE|ALTER TABLE) "technician_service_categories"/i);
});

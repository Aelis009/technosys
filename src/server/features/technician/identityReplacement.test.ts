import assert from "node:assert/strict";
import { test } from "node:test";
import { handleIdentityReplacement } from "./identityReplacement.server.ts";
import { validateIdentityDocument } from "./identityDocument.ts";
import { deliverTechnicianDocument } from "./documentDelivery.ts";
import { AuthorizationError } from "../../auth/session.ts";

test("identity replacement rejects cross-origin requests before reading or uploading", async () => {
	const request = new Request("https://technosys.example/api/technician/identity-replacement", {
		method: "POST", headers: { origin: "https://attacker.example" }, body: "untrusted",
	});
	const result = await handleIdentityReplacement(request);
	assert.equal(result.status, 403);
	assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("identity images reject spoofed and oversized input", () => {
	assert.throws(() => validateIdentityDocument({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "id.png" }));
	assert.throws(() => validateIdentityDocument({ bytes: new Uint8Array(5 * 1024 * 1024 + 1), mimeType: "image/jpeg", fileName: "id.jpg" }));
});

test("private document delivery denies unauthorized readers before lookup", async () => {
	let lookedUp = false;
	const response = await deliverTechnicianDocument("00000000-0000-4000-8000-000000000001", {
		authorize: async () => { throw new AuthorizationError(); },
		find: async () => { lookedUp = true; return undefined; },
		fetchDocument: async () => { throw new Error("must not fetch"); },
	});
	assert.equal(response.status, 403);
	assert.equal(lookedUp, false);
	assert.equal(response.headers.get("cache-control"), "private, no-store");
});

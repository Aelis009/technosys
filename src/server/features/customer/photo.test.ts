import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanupUnreferencedCustomerPhoto, deliverCustomerPhotoWith, replacePrivatePhoto } from "./photo.server.ts";
import { validateIdentityDocument } from "../technician/identityDocument.ts";
import { AuthorizationError } from "../../auth/session.ts";
import { uploadCustomerProfilePhoto } from "../../cloudinary.ts";
import { fetchPrivateCloudinaryDocument } from "../technician/documentDelivery.ts";

test("photo replacement deletes old asset only after swap, and compensates failed swap", async () => {
	const events: string[] = [];
	await replacePrivatePhoto(
		async () => { events.push("upload"); return { publicId: "new" }; },
		async () => { events.push("commit"); return "old"; },
		async (id) => { events.push(`delete:${id}`); },
	);
	assert.deepEqual(events, ["upload", "commit", "delete:old"]);
	events.length = 0;
	await assert.rejects(replacePrivatePhoto(
		async () => ({ publicId: "new" }),
		async () => { throw new Error("db failed"); },
		async (id) => { events.push(`delete:${id}`); },
	), /db failed/);
	assert.deepEqual(events, ["delete:new"]);
});
test("ambiguous commit never deletes a photo found referenced under the lock", async () => {
	const id = "technosys/customer-photos/12345678-abcd";
	const deleted: string[] = [];
	const checks: string[] = [];
	await assert.rejects(replacePrivatePhoto(
		async () => ({ publicId: id }),
		async () => { throw new Error("commit outcome unknown"); },
		(candidate) => cleanupUnreferencedCustomerPhoto(candidate, {
			withLockedReferenceCheck: async (value, visit) => {
				checks.push(value);
				await visit(true); // The commit succeeded despite the connection error.
			},
			remove: async (value) => { deleted.push(value); },
			logFailure: () => assert.fail("a successful reference lookup should not fail"),
		}),
	), /commit outcome unknown/);
	assert.deepEqual(checks, [id]);
	assert.deepEqual(deleted, []);
});
test("cleanup skips deletion and logs safely on reference lookup failure", async () => {
	let deleted = 0;
	let logged = 0;
	await cleanupUnreferencedCustomerPhoto("technosys/customer-photos/12345678-abcd", {
		withLockedReferenceCheck: async () => { throw new Error("sensitive database details"); },
		remove: async () => { deleted++; },
		logFailure: () => { logged++; },
	});
	assert.equal(deleted, 0);
	assert.equal(logged, 1);
});
test("cleanup deletes only unreferenced customer assets while check lock is held", async () => {
	const events: string[] = [];
	await cleanupUnreferencedCustomerPhoto("technosys/customer-photos/12345678-abcd", {
		withLockedReferenceCheck: async (_id, visit) => {
			events.push("lock", "checked");
			await visit(false);
			events.push("unlock");
		},
		remove: async () => { events.push("delete"); },
		logFailure: () => assert.fail("cleanup should succeed"),
	});
	assert.deepEqual(events, ["lock", "checked", "delete", "unlock"]);
});
test("photo input rejects spoofed content and oversized files", () => {
	assert.throws(() => validateIdentityDocument({ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", fileName: "photo.png" }));
	assert.throws(() => validateIdentityDocument({ bytes: new Uint8Array(5 * 1024 * 1024 + 1), mimeType: "image/jpeg", fileName: "photo.jpg" }));
	assert.equal(validateIdentityDocument({ bytes: new Uint8Array([0xff, 0xd8, 0xff]), mimeType: "image/jpeg", fileName: "photo.jpg" }).format, "jpg");
});
test("private photo delivery authorizes before owner-only lookup and forbids caching", async () => {
	let lookups = 0;
	const denied = await deliverCustomerPhotoWith({
		owner: async () => { throw new AuthorizationError(); },
		find: async () => { lookups++; return undefined; },
		fetch: async () => { throw new Error("must not fetch"); },
	});
	assert.equal(denied.status, 403);
	assert.equal(lookups, 0);
	const response = await deliverCustomerPhotoWith({
		owner: async () => "owner-id",
		find: async (id) => { assert.equal(id, "owner-id"); return { publicId: "photo", url: "url" }; },
		fetch: async () => ({ bytes: new Uint8Array([1, 2]), mime: "image/png" }),
	});
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("cache-control"), "private, no-store");
	assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
});
test("customer photo upload requests an authenticated Cloudinary asset", async (t) => {
	const original = globalThis.fetch;
	t.after(() => { globalThis.fetch = original; });
	globalThis.fetch = async (_input, init) => {
		const form = init?.body as FormData;
		const id = String(form.get("public_id"));
		assert.match(id, /^technosys\/customer-photos\//);
		assert.equal(form.get("type"), "authenticated");
		return Response.json({ public_id: id, secure_url: `https://res.cloudinary.com/test/image/authenticated/${id}.jpg`, format: "jpg", bytes: 3, resource_type: "image", type: "authenticated" });
	};
	const result = await uploadCustomerProfilePhoto({
		config: { cloudName: "test", apiKey: "key", apiSecret: "secret" },
		bytes: new Uint8Array([0xff, 0xd8, 0xff]), mimeType: "image/jpeg", format: "jpg",
	});
	assert.match(result.publicId, /^technosys\/customer-photos\//);
});
test("private photo proxy refuses foreign folders and untrusted URLs before fetching", async (t) => {
	const original = globalThis.fetch;
	t.after(() => { globalThis.fetch = original; });
	let requests = 0;
	globalThis.fetch = async () => { requests++; throw new Error("unexpected provider call"); };
	const config = { cloudName: "test", apiKey: "key", apiSecret: "secret" };
	for (const metadata of [
		{ publicId: "technosys/technician-photos/abc", url: "https://res.cloudinary.com/test/image/authenticated/technosys/technician-photos/abc.jpg" },
		{ publicId: "technosys/customer-photos/abc", url: "https://attacker.invalid/test/image/authenticated/technosys/customer-photos/abc.jpg" },
		{ publicId: "technosys/customer-photos/abc", url: "https://res.cloudinary.com/test/image/upload/technosys/customer-photos/abc.jpg" },
	]) await assert.rejects(fetchPrivateCloudinaryDocument(metadata, "customer-photos", config));
	assert.equal(requests, 0);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { handleTechnicianPhotoChange } from "./photo.server.ts";

test("photo mutations reject cross-origin and absent origin before authorization", async () => {
	for (const headers of [new Headers({ origin: "https://attacker.example" }), new Headers()]) {
		const response = await handleTechnicianPhotoChange(new Request(
			"https://technosys.example/api/technician/profile-photo/00000000-0000-4000-8000-000000000001",
			{ method: "DELETE", headers },
		), "00000000-0000-4000-8000-000000000001");
		assert.equal(response.status, 403);
		assert.equal(response.headers.get("cache-control"), "private, no-store");
	}
});

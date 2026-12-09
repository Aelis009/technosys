import assert from "node:assert/strict";
import { test } from "node:test";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { createServer } from "vite";

test("signed-out users cannot open private staff pages by URL", async (t) => {
	const env = {
		DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused",
		JWT_SECRET: "test-session-secret-for-route-guards",
		OTP_SECRET: "test-otp-secret-for-route-guards-only",
	};
	for (const [key, value] of Object.entries(env)) {
		const previous = process.env[key];
		process.env[key] = value;
		t.after(() => {
			if (previous === undefined) delete process.env[key];
			else process.env[key] = previous;
		});
	}
	const vite = await createServer({
		configFile: false,
		plugins: [tanstackStart()],
		server: { host: "127.0.0.1", port: 0 },
	});
	t.after(() => vite.close());
	await vite.listen();
	const origin = vite.resolvedUrls?.local[0];
	assert.ok(origin);

	for (const path of [
		"/admin/customers",
		"/technician/availability",
		"/technician/feedback",
		"/admin/subscriptions",
		"/technician/subscription",
	]) {
		const response: Response = await fetch(new URL(path, origin), {
			redirect: "manual",
		});
		await response.body?.cancel();
		assert.equal(response.status, 307, path);
		assert.equal(response.headers.get("location"), "/technician/login", path);
	}
});

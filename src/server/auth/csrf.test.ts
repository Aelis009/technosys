import assert from "node:assert/strict";
import { test } from "node:test";
import { assertSameOrigin, CsrfError, expectedRequestOrigin } from "./csrf.ts";

test("Render requests use the configured HTTPS origin and still reject cross-site mutations", (t) => {
	const originalUrl = process.env.RENDER_EXTERNAL_URL;
	t.after(() => {
		if (originalUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
		else process.env.RENDER_EXTERNAL_URL = originalUrl;
	});

	const internal = "http://localhost:10000";
	const external = "https://technosys-demo.onrender.com";
	const request = (headers: HeadersInit) => new Request(`${internal}/_serverFn/login`, {
		method: "POST",
		headers,
	});

	process.env.RENDER_EXTERNAL_URL = external;
	assert.equal(expectedRequestOrigin(request({})), external);
	assert.doesNotThrow(() => assertSameOrigin(request({ origin: external, "sec-fetch-site": "same-origin" })));
	assert.throws(() => assertSameOrigin(request({})), CsrfError);
	assert.throws(() => assertSameOrigin(request({ origin: external, "sec-fetch-site": "cross-site" })), CsrfError);
	assert.throws(() => assertSameOrigin(request({
		origin: "https://other.example",
		"x-forwarded-host": "other.example",
		"x-forwarded-proto": "https",
	})), CsrfError);

	delete process.env.RENDER_EXTERNAL_URL;
	assert.doesNotThrow(() => assertSameOrigin(request({ origin: internal })));
	assert.throws(() => assertSameOrigin(request({ origin: external })), CsrfError);
});

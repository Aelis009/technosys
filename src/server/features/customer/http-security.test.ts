import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { toJSON } from "seroval";
import { createServer, type Plugin } from "vite";

test("customer HTTP endpoints reject cross-origin requests and wrong account types", async (t) => {
	for (const [key, value] of Object.entries({
		DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused",
		JWT_SECRET: "http-test-secret-do-not-use-xxxxxxxxxxxxxxxx",
		OTP_SECRET: "http-test-otp-secret-do-not-use-xxxxxxxxxxxx",
	})) {
		const old = process.env[key];
		process.env[key] = value;
		t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
	}
	// These replacements exist only in this isolated Vite server: no real
	// session, database connection, SMTP, or Cloudinary is used by this test.
	const writes: unknown[] = [];
	(globalThis as typeof globalThis & { __customerHttpWrites?: unknown[] }).__customerHttpWrites = writes;
	t.after(() => { delete (globalThis as typeof globalThis & { __customerHttpWrites?: unknown[] }).__customerHttpWrites; });
	const mocks: Plugin = {
		name: "customer-http-security-test-mocks",
		enforce: "pre",
		transform(code, id) {
			if (id.replaceAll("\\", "/").split("?")[0].endsWith("/src/db/index.ts")) {
				return `export const db = { update() { return { set(value) { return { where() { globalThis.__customerHttpWrites.push(value); return Promise.resolve(); } }; } }; } }; export async function closeDb() {}`;
			}
			if (id.replaceAll("\\", "/").split("?")[0].endsWith("/src/server/auth/session.ts")) {
				const marker = "export async function getCurrentUser(): Promise<AuthenticatedUser | null> {";
				assert.ok(code.includes(marker));
				return code.replace(marker, `${marker}
					const { getRequest } = await import("@tanstack/react-start/server");
					const role = getRequest().headers.get("x-test-account");
					if (!role || role === "guest") return null;
					return { id: "00000000-0000-4000-8000-000000000001", name: "Test", email: null, mobile: "9000000000", roles: [role] };
				`);
			}
		},
	};
	const vite = await createServer({
		configFile: false,
		resolve: { tsconfigPaths: true },
		plugins: [mocks, tanstackStart(), viteReact()],
		server: { host: "127.0.0.1", port: 0 },
	});
	t.after(() => vite.close());
	await vite.listen();
	const base = vite.resolvedUrls?.local[0];
	assert.ok(base);
	const origin = new URL(base).origin;

	async function serverFnIds(path: string) {
		const response = await fetch(new URL(path, base));
		assert.equal(response.status, 200);
		const source = await response.text();
		const ids = [...source.matchAll(/createClientRpc\(["']([A-Za-z0-9_-]+)["']\)/g)].map((m) => m[1]);
		assert.ok(ids.length, source.slice(0, 500));
		return ids;
	}
	const ids = [
		...await serverFnIds("/src/server/features/customer/address-functions.ts"),
		...await serverFnIds("/src/server/features/customer/email-functions.ts"),
		...await serverFnIds("/src/server/features/customer/photo-functions.ts"),
		...await serverFnIds("/src/server/features/customer/profile.ts"),
	];
	assert.equal(ids.length, 9, "all expected customer functions must be covered");
	const [geocodeId] = await serverFnIds("/src/server/features/customer/address-lookup.ts");
	for (const headers of [{ origin: "https://attacker.invalid" }, { origin, "sec-fetch-site": "cross-site" }, {}] as Record<string, string>[]) {
		const response = await fetch(new URL(`/_serverFn/${geocodeId}`, base), {
			method: "POST", headers: { ...headers, "x-test-account": "customer", "content-type": "application/json", "x-tsr-serverfn": "true" },
			body: JSON.stringify(toJSON({ data: { lat: 21.17, lon: 72.83 } })),
		});
		const body = await response.text();
		assert.ok(response.status === 403 || /Request origin is not allowed/.test(body));
	}
	// GET is the first address function; all remaining IDs are POST mutations.
	for (const id of ids.slice(1)) {
		const url = new URL(`/_serverFn/${id}`, base);
		for (const headers of [
			{ origin: "https://attacker.invalid" },
			{ origin, "sec-fetch-site": "cross-site" },
			{},
		] as Record<string, string>[]) {
			const response = await fetch(url, { method: "POST", headers: {
				...headers, "x-test-account": "customer", "content-type": "application/json",
				"x-tsr-serverfn": "true",
			}, body: JSON.stringify(toJSON({ data: {} })) });
			const body = await response.text();
			assert.ok(response.status === 403 || /Request origin is not allowed/.test(body), `CSRF ${id}: ${response.status} ${body}`);
		}
	}
	// The GET profile function and private image route must reject all other account types.
	for (const role of ["guest", "technician", "admin"]) {
		const lookup = await fetch(new URL(`/_serverFn/${geocodeId}`, base), {
			method: "POST", headers: { origin, "x-test-account": role, "content-type": "application/json", "x-tsr-serverfn": "true" },
			body: JSON.stringify(toJSON({ data: { lat: 21.17, lon: 72.83 } })),
		});
		assert.match(await lookup.text(), role === "guest" ? /Authentication is required/ : /permission/);
		const response = await fetch(new URL(`/_serverFn/${ids[0]}`, base), { headers: { origin, "x-test-account": role, "x-tsr-serverfn": "true" } });
		const body = await response.text();
		assert.match(body, role === "guest" ? /Authentication is required/ : /permission/, `profile ${role}: ${response.status} ${body}`);
		const photo: Response = await fetch(new URL("/api/customer/profile-photo", base), { headers: { "x-test-account": role } });
		assert.equal(photo.status, role === "guest" ? 401 : 403);
		assert.equal(photo.headers.get("cache-control"), "private, no-store");
		const input = [
			{ label: "Home", addressLine: "Road", area: "", city: "Surat", state: "Gujarat", pincode: "395001", latitude: "", longitude: "", isDefault: false },
			{ id: "00000000-0000-4000-8000-000000000002" },
			{ id: "00000000-0000-4000-8000-000000000002" },
			{ email: "test@example.invalid" }, { email: "test@example.invalid", code: "123456" },
			null, undefined, { name: "Test Name" },
		];
		for (let i = 1; i < ids.length; i++) {
			const photoData = new FormData();
			photoData.append("photo", new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }), "test.jpg");
			const multipart = i === 6;
			const response = await fetch(new URL(`/_serverFn/${ids[i]}`, base), {
				method: "POST", headers: {
					origin, "x-test-account": role, "x-tsr-serverfn": "true",
					...(multipart ? {} : { "content-type": "application/json" }),
				},
				body: multipart ? photoData : JSON.stringify(toJSON({ data: input[i - 1] })),
			});
			const body = await response.text();
			assert.match(body, role === "guest" ? /Authentication is required/ : /permission/, `mutation ${i}, ${role}: ${response.status} ${body}`);
		}
	}
	assert.equal(writes.length, 0, "rejected requests must not write");
	const good = await fetch(new URL(`/_serverFn/${ids[8]}`, base), {
		method: "POST", headers: { origin, "x-test-account": "customer", "x-tsr-serverfn": "true", "content-type": "application/json" },
		body: JSON.stringify(toJSON({ data: { name: "  Test Customer  " } })),
	});
	const goodBody = await good.text();
	assert.equal(good.status, 200);
	assert.match(goodBody, /success/);
	assert.equal((writes[0] as { name: string }).name, "Test Customer");
	const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
	await t.test("guest profile redirects to name-only mobile login in headless Chrome", { skip: existsSync(chrome) ? undefined : "Chrome not installed" }, async (browserTest) => {
		const dir = await mkdtemp(join(process.env.TEMP ?? ".", "technosys-browser-test-"));
		browserTest.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }));
		const { stdout } = await promisify(execFile)(chrome, [
			"--headless", "--disable-gpu", "--no-sandbox", "--disable-background-networking",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
			`--user-data-dir=${dir}`, "--dump-dom", new URL("/customer/profile", base).href,
		], { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 });
		assert.match(stdout, /Customer login or signup/);
		assert.match(stdout, /mobile number/i);
		assert.doesNotMatch(stdout, /Invoice email/);
	});
});

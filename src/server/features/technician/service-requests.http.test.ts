import assert from "node:assert/strict";
import { test } from "node:test";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { toJSON } from "seroval";
import { createServer, type Plugin } from "vite";

test("service request HTTP authorization, CSRF and session ownership", async (t) => {
	for (const [key, value] of Object.entries({ DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused", JWT_SECRET: "test-secret-not-real-xxxxxxxxxxxxxxxxxxxx", OTP_SECRET: "test-secret-not-real-xxxxxxxxxxxxxxxxxxxx" })) {
		const previous = process.env[key]; process.env[key] = value;
		t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
	}
	const writes: unknown[] = [];
	(globalThis as typeof globalThis & { __serviceWrites?: unknown[] }).__serviceWrites = writes;
	t.after(() => { delete (globalThis as typeof globalThis & { __serviceWrites?: unknown[] }).__serviceWrites; });
	const mocks: Plugin = {
		name: "service-http-mocks", enforce: "pre",
		transform(code, id) {
			const path = id.replaceAll("\\", "/").split("?")[0];
			if (path.endsWith("/src/db/index.ts")) return "export const db = {}; export async function closeDb() {}";
			if (path.endsWith("/src/server/features/technician/service-requests.server.ts")) return `
				export async function submitServiceRequestForOwner(db, owner, category) { globalThis.__serviceWrites.push({owner, category}); return {success:true}; }
				export async function decideServiceRequest(db, reviewer, data) { globalThis.__serviceWrites.push({reviewer, data}); return {success:true}; }
			`;
			if (path.endsWith("/src/server/auth/session.ts")) {
				const marker = "export async function getCurrentUser(): Promise<AuthenticatedUser | null> {";
				assert.ok(code.includes(marker));
				return code.replace(marker, `${marker}
					const { getRequest } = await import("@tanstack/react-start/server");
					const role = getRequest().headers.get("x-test-account");
					if (!role || role === "guest") return null;
					return { id: "00000000-0000-4000-8000-000000000001", name: "Test", email: null, mobile: null, roles: [role] };
				`);
			}
		},
	};
	const vite = await createServer({ configFile: false, resolve: { tsconfigPaths: true }, plugins: [mocks, tanstackStart(), viteReact()], server: { host: "127.0.0.1", port: 0 } });
	t.after(() => vite.close());
	await vite.listen();
	const base = vite.resolvedUrls?.local[0]; assert.ok(base);
	const origin = new URL(base).origin;
	const source = await (await fetch(new URL("/src/server/features/technician/service-requests.ts", base))).text();
	const ids = [...source.matchAll(/createClientRpc\(["']([A-Za-z0-9_-]+)["']\)/g)].map((m) => m[1]);
	assert.equal(ids.length, 5);
	const uuid = "00000000-0000-4000-8000-000000000002";
	const inputs = [{ categoryId: uuid }, { technicianId: uuid, requestId: uuid, decision: "approved", reason: "" }];
	async function post(id: string, data: unknown, role: string, headers: Record<string, string>) {
		const response = await fetch(new URL(`/_serverFn/${id}`, base), { method: "POST", headers: { ...headers, "x-test-account": role, "content-type": "application/json", "x-tsr-serverfn": "true" }, body: JSON.stringify(toJSON({ data })) });
		return { response, body: await response.text() };
	}
	for (const [index, role] of [[1, "technician"], [4, "admin"]] as const) {
		for (const headers of [{ origin: "https://attacker.invalid" }, { origin, "sec-fetch-site": "cross-site" }, {}] as Record<string, string>[]) {
			const result = await post(ids[index], inputs[index === 1 ? 0 : 1], role, headers);
			assert.ok(result.response.status === 403 || /Request origin is not allowed/.test(result.body));
		}
	}
	for (const [index, roles] of [[1, ["guest", "customer", "admin"]], [4, ["guest", "customer", "technician"]]] as const) {
		for (const role of roles) {
			const result = await post(ids[index], inputs[index === 1 ? 0 : 1], role, { origin });
			assert.match(result.body, role === "guest" ? /Authentication is required/ : /permission/);
		}
	}
	assert.equal(writes.length, 0);
	const spoof = await post(ids[1], { categoryId: uuid, technicianId: uuid }, "technician", { origin });
	assert.match(spoof.body, /Unrecognized key|unrecognized_keys/i);
	assert.equal(writes.length, 0);
	const good = await post(ids[1], inputs[0], "technician", { origin });
	assert.equal(good.response.status, 200);
	assert.deepEqual(writes[0], { owner: "00000000-0000-4000-8000-000000000001", category: uuid });
	const goodReview = await post(ids[4], inputs[1], "admin", { origin });
	assert.equal(goodReview.response.status, 200);
	assert.equal((writes[1] as { reviewer: string }).reviewer, "00000000-0000-4000-8000-000000000001");
});

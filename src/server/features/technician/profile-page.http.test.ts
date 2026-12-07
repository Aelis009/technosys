import assert from "node:assert/strict";
import { test } from "node:test";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { createServer, type Plugin } from "vite";

test("profile page boundary enforces role and preserves section behavior", async (t) => {
	const state = { role: "technician", status: "approved", active: "active", archived: false, missing: false, fail: "", queries: [] as string[], auth: 0 };
	const globals = globalThis as typeof globalThis & { __profileTest?: typeof state };
	globals.__profileTest = state;
	t.after(() => { delete globals.__profileTest; });
	const mocks: Plugin = {
		name: "profile-page-fixtures", enforce: "pre",
		transform(code, id) {
			const path = id.replaceAll("\\", "/").split("?")[0];
			if (path.endsWith("/src/db/index.ts")) return `
				import { getTableName } from "drizzle-orm";
				export const db = { select(fields) {
					let table;
					const q = new Proxy({}, { get(_, key) {
						if (key === "then") return (resolve, reject) => {
							const s = globalThis.__profileTest; s.queries.push(table);
							if (s.fail === table) return Promise.reject(new Error("fixture failure")).then(resolve, reject);
							const row = { id:"profile-owner", verificationStatus:s.status, activeStatus:s.active, archivedAt:s.archived ? new Date() : null, gender:"", dateOfBirth:null, name:"Electrical" };
							const values = table === "technician_profiles" ? (s.missing ? [] : [row]) :
								table === "technician_service_categories" ? [{name:"Electrical"}] : [];
							return Promise.resolve(values).then(resolve, reject);
						};
						if (key === "from") return t => { table = getTableName(t); return q; };
						return () => q;
					} });
					return q;
				} };
				export async function closeDb() {}
			`;
			if (path.endsWith("/src/server/auth/session.ts")) {
				const marker = "export async function getCurrentUser(): Promise<AuthenticatedUser | null> {";
				assert.ok(code.includes(marker));
				return code.replace(marker, `${marker}
					const s = (globalThis as any).__profileTest; s.auth++;
					if (s.role === "guest") return null;
					return { id:"owner", name:"Owner", email:null, mobile:null, roles:[s.role] };
				`);
			}
		},
	};
	const vite = await createServer({ configFile: false, resolve: { tsconfigPaths: true }, plugins: [mocks, tanstackStart(), viteReact()], server: { host: "127.0.0.1", port: 0 } });
	t.after(() => vite.close());
	await vite.listen();
	const base = vite.resolvedUrls?.local[0]; assert.ok(base);
	const source = await (await fetch(new URL("/src/server/features/technician/profile-page.ts", base))).text();
	const id = source.match(/createClientRpc\(["']([A-Za-z0-9_-]+)["']\)/)?.[1]; assert.ok(id);
	async function request() {
		state.queries.length = 0; state.auth = 0;
		const response = await fetch(new URL(`/_serverFn/${id}`, base), { headers: { origin: new URL(base!).origin, "x-tsr-serverfn": "true" } });
		assert.match(response.headers.get("cache-control") ?? "", /private.*no-store/);
		return response.text();
	}
	for (const role of ["guest", "admin", "customer"]) {
		state.role = role;
		assert.match(await request(), role === "guest" ? /Authentication is required/ : /permission/);
		assert.equal(state.auth, 1);
		assert.equal(state.queries.length, 0);
	}
	state.role = "technician";
	const approved = await request();
	assert.match(approved, /Electrical/);
	assert.equal(state.auth, 1);
	assert.equal(state.queries.filter((q) => q === "technician_profiles").length, 2);
	state.status = "pending";
	const pending = await request();
	assert.doesNotMatch(pending, /"Electrical".*"Electrical"/);
	assert.equal(state.queries.filter((q) => q === "technician_service_categories").length, 1);
	state.status = "approved"; state.active = "suspended";
	await request();
	assert.equal(state.queries.filter((q) => q === "technician_service_categories").length, 1);
	state.active = "active"; state.archived = true;
	await request();
	assert.equal(state.queries.filter((q) => q === "technician_service_categories").length, 1);
	state.archived = false; state.missing = true;
	assert.match(await request(), /permission/);
	state.missing = false; state.fail = "technician_bank_details";
	const partial = await request();
	assert.match(partial, /Electrical/);
	assert.match(partial, /"s":0/);
});

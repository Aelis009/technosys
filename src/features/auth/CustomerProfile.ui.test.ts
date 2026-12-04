import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createServer, type Plugin } from "vite";

const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
test("customer profile fits laptop and mobile and opens the address form", { skip: existsSync(chrome) ? undefined : "Chrome not installed" }, async (t) => {
	for (const [key, value] of Object.entries({
		DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused",
		JWT_SECRET: "profile-test-secret-do-not-use-xxxxxxxxxxxxxxxx",
		OTP_SECRET: "profile-test-otp-secret-do-not-use-xxxxxxxxxxxx",
	})) {
		const old = process.env[key]; process.env[key] = value;
		t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
	}
	const fixture = {
		name: "Anita Sharma", mobile: "9876543210", isMobileVerified: true,
		email: null, isEmailVerified: false, ready: false, hasPhoto: false,
		addresses: [{ id: "00000000-0000-4000-8000-000000000002", label: "Home", addressLine: "12 Garden Road", area: "Adajan", city: "Surat", state: "Gujarat", pincode: "395009", latitude: "21.1702000", longitude: "72.8311000", isDefault: true, isUsable: true }],
	};
	(globalThis as typeof globalThis & { __profileFixture?: unknown }).__profileFixture = fixture;
	t.after(() => { delete (globalThis as typeof globalThis & { __profileFixture?: unknown }).__profileFixture; });
	const mocks: Plugin = { name: "profile-ui-fixture", enforce: "pre", transform(code, id) {
		const path = id.replaceAll("\\", "/").split("?")[0];
		if (path.endsWith("/src/db/index.ts")) return "export const db = {}; export async function closeDb() {}";
		if (path.endsWith("/src/server/auth/session.ts")) {
			const marker = "export async function getCurrentUser(): Promise<AuthenticatedUser | null> {";
			assert.ok(code.includes(marker));
			return code.replace(marker, `${marker} return { id: "00000000-0000-4000-8000-000000000001", name: globalThis.__profileFixture.name, email: null, mobile: "9876543210", roles: ["customer"] };`);
		}
		if (path.endsWith("/src/server/features/customer/address-functions.ts")) {
			const marker = 'export const getCustomerProfile = createServerFn({ method: "GET" }).handler(async () => {';
			assert.ok(code.includes(marker));
			return code.replace(marker, `${marker} return globalThis.__profileFixture;`);
		}
		if (path.endsWith("/src/server/features/customer/address-lookup.ts")) {
			const marker = ".handler(async ({ data }) => {";
			assert.ok(code.includes(marker));
			return code.replace(marker, `${marker} return { status: "found", displayName: "Mock Road, Surat", address: { houseNumber: "12", street: "Mock Road", area: "Adajan", city: "Surat", state: "Gujarat", pincode: "395009" } };`);
		}
	} };
	const vite = await createServer({ configFile: false, resolve: { tsconfigPaths: true }, plugins: [mocks, tailwindcss(), tanstackStart(), viteReact()], server: { host: "127.0.0.1", port: 0 } });
	t.after(() => vite.close());
	await vite.listen();
	const base = vite.resolvedUrls?.local[0]; assert.ok(base);
	const dir = await mkdtemp(join(process.env.TEMP ?? ".", "technosys-profile-ui-"));
	const child = spawn(chrome, ["--headless", "--disable-gpu", "--no-sandbox", "--disable-background-networking", "--remote-debugging-port=0", "--remote-allow-origins=*", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", `--user-data-dir=${dir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
	t.after(async () => { child.kill(); await new Promise<void>((resolve) => { if (child.exitCode !== null) resolve(); else { child.once("exit", () => resolve()); setTimeout(resolve, 3000); } }); await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 }); });
	const browserUrl = await new Promise<string>((resolve, reject) => {
		let output = "";
		const timeout = setTimeout(() => reject(new Error("Chrome debugging endpoint unavailable")), 20_000);
		child.stderr.on("data", (chunk) => { output += chunk.toString(); const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(output); if (match) { clearTimeout(timeout); resolve(match[1]); } });
		child.once("exit", () => { clearTimeout(timeout); reject(new Error(`Chrome exited: ${output}`)); });
	});
	const debuggerHttp = browserUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*/, "");
	const target = await (await fetch(`${debuggerHttp}/json/new?about:blank`, { method: "PUT" })).json() as { webSocketDebuggerUrl: string };
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error("Chrome connection failed")); });
	t.after(() => socket.close());
	let sequence = 0;
	const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data));
		if (message.method === "Fetch.requestPaused") {
			socket.send(JSON.stringify({ id: ++sequence, method: "Fetch.fulfillRequest", params: {
				requestId: message.params.requestId, responseCode: 200,
				responseHeaders: [{ name: "Content-Type", value: "image/png" }],
				body: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6R8AAAAASUVORK5CYII=",
			} }));
			return;
		}
		const waiter = pending.get(message.id); if (!waiter) return; pending.delete(message.id); message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
	};
	async function call(method: string, params: object = {}): Promise<any> {
		const id = ++sequence;
		return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
	}
	async function evaluate(expression: string) {
		const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
		return result.result.value;
	}
	await call("Page.enable");
	await call("Fetch.enable", { patterns: [{ urlPattern: "*://tile.openstreetmap.org/*" }] });
	for (const [width, height] of [[1440, 900], [390, 844]]) {
		(globalThis as typeof globalThis & { __profileFixture?: unknown }).__profileFixture = width === 1440 ? fixture : { ...fixture, name: null, addresses: [] };
		await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
		await call("Page.navigate", { url: new URL("/customer/profile", base).href });
		const result = await evaluate(`new Promise(resolve => { let n=0; const check=()=>{ const s=document.querySelector('#saved-addresses'); if(s && s.innerText.includes(${JSON.stringify(width === 1440 ? "Home" : "No addresses saved yet")})) return resolve({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth, text:document.body.innerText}); if(++n>300) return resolve(null); setTimeout(check,100); }; check(); })`);
		assert.ok(result, `profile loaded at ${width}px`);
		assert.ok(result.scroll <= result.width, `horizontal overflow at ${width}px: ${result.scroll} > ${result.width}`);
		assert.match(result.text, width === 1440 ? /3 of 4 complete/ : /1 of 4 complete/);
		assert.match(result.text, /Verify email/);
		assert.match(result.text, width === 1440 ? /Home/ : /No addresses saved yet/);
		if (width === 390) assert.equal(await evaluate(`document.querySelector('#customer-name').value`), "");
		const screenshot = await call("Page.captureScreenshot", { format: "png" });
		await writeFile(join("C:\\Users\\EnactOn PC\\AppData\\Local\\Temp\\opencode", `customer-profile-${width}.png`), Buffer.from(screenshot.data, "base64"));
		if (width === 1440) {
			await evaluate(`[...document.querySelectorAll('#saved-addresses button')].find(b => b.textContent.includes('Edit')).click()`);
			assert.match(await evaluate(`document.querySelector('dialog[open]').innerText`), /Map pin selected/);
			await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Pick on map')).click()`);
			assert.equal(await evaluate(`new Promise(resolve => {let n=0; const check=()=>{if(document.querySelector('.leaflet-marker-icon'))return resolve(true); if(++n>100)return resolve(false); setTimeout(check,100)}; check()})`), true);
			await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim()==='Cancel' && b.closest('dialog').innerText.includes('Selected address')).click()`);
			await evaluate(`document.querySelector('dialog[open] button[aria-label="Close modal"]').click()`);
		}
		assert.equal(await evaluate(`(document.querySelector('#saved-addresses button')?.click(), true)`), true);
		assert.equal(await evaluate(`new Promise(resolve => setTimeout(() => resolve(!!document.querySelector('dialog[open] input#address-label')), 200))`), true);
		assert.equal(await evaluate(`document.querySelector('dialog[open]')?.scrollWidth <= document.querySelector('dialog[open]')?.clientWidth`), true);
		assert.equal(await evaluate(`!!document.querySelector('dialog[open] #address-latitude, dialog[open] #address-longitude')`), false);
		await evaluate(`(() => { const input = document.querySelector('#address-addressLine'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input, 'Manual house'); input.dispatchEvent(new Event('input', {bubbles:true})); })()`);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Pick on map')).click()`);
		const mapReady = await evaluate(`new Promise(resolve => { let n=0; const check=()=> { const m=document.querySelector('.leaflet-container'); if(m && m.clientWidth && m.querySelector('.leaflet-control-attribution')) return resolve({width:m.clientWidth, height:m.clientHeight, attribution:m.innerText}); if(++n>200)return resolve(null); setTimeout(check,100); }; check(); })`);
		assert.ok(mapReady, `map rendered at ${width}px`);
		assert.match(mapReady.attribution, /OpenStreetMap/);
		assert.ok(mapReady.height >= 200);
		assert.equal(await evaluate(`new Promise(resolve => { let n=0; const check=()=>{if([...document.querySelectorAll('.leaflet-tile')].some(img => img.complete && img.naturalWidth)) return resolve(true); if(++n>100)return resolve(false); setTimeout(check,100)}; check()})`), true);
		assert.equal(await evaluate(`[...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth)`), true);
		const mapScreenshot = await call("Page.captureScreenshot", { format: "png" });
		await writeFile(join("C:\\Users\\EnactOn PC\\AppData\\Local\\Temp\\opencode", `customer-map-${width}.png`), Buffer.from(mapScreenshot.data, "base64"));
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Place pin at map center')).click()`);
		assert.equal(await evaluate(`new Promise(resolve => { let n=0; const check=()=> { const b=[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim()==='Confirm'); if(b && !b.disabled) return resolve(true); if(++n>100)return resolve(false); setTimeout(check,100); }; check(); })`), true);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim()==='Confirm').click()`);
		assert.equal(await evaluate(`new Promise(resolve => setTimeout(() => resolve(document.querySelector('#address-addressLine').value), 200))`), "Manual house");
		assert.equal(await evaluate(`document.querySelector('#address-city').value`), "Surat");
		assert.match(await evaluate(`document.querySelector('dialog[open]').innerText`), /Map pin selected/);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Pick on map')).click()`);
		await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
		await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
		assert.equal(await evaluate(`new Promise(resolve => setTimeout(() => resolve(document.querySelectorAll('dialog[open]').length), 200))`), 1);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.includes('Pick on map')).click()`);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim()==='Clear pin').click()`);
		await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim()==='Confirm').click()`);
		assert.match(await evaluate(`document.querySelector('dialog[open]').innerText`), /Map pin optional/);
		assert.equal(await evaluate(`document.querySelector('#address-addressLine').value`), "Manual house");
		await evaluate(`document.querySelector('dialog[open] button[aria-label="Close modal"]').click()`);
	}
});

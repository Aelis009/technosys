import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { createServer, type Plugin } from "vite";

const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const id = "00000000-0000-4000-8000-000000000001";
const serviceId = "00000000-0000-4000-8000-000000000002";

test("technician profile is responsive and profile actions use in-page dialogs", {
	skip: existsSync(chrome) ? undefined : "Chrome not installed",
}, async (t) => {
	for (const [key, value] of Object.entries({
		DATABASE_URL: "postgres://unused:unused@127.0.0.1:1/unused",
		JWT_SECRET: "technician-ui-test-secret-do-not-use-xxxxxxxx",
		OTP_SECRET: "technician-ui-test-otp-do-not-use-xxxxxxxxxx",
	})) {
		const old = process.env[key];
		process.env[key] = value;
		t.after(() => {
			if (old === undefined) delete process.env[key];
			else process.env[key] = old;
		});
	}
	const fixture = {
		auth: {
			status: "authenticated",
			user: { id, name: "Anita Sharma", roles: ["technician"] },
			technicianStatus: {
				id,
				hasPhoto: false,
				verificationStatus: "approved",
				activeStatus: "active",
				coinBalance: "20.50",
				verificationReason: null,
				suspensionReason: null,
			},
			canAccessTechnicianDashboard: true,
			needsCustomerProfile: false,
		},
		page: [
			{
				name: "Anita Sharma",
				email: "anita@example.invalid",
				mobile: "9876543210",
				gender: "female",
				dateOfBirth: "1992-04-15",
				addressLine: "12 Garden Road",
				area: "Adajan",
				city: "Surat",
				state: "Gujarat",
				pincode: "395009",
				pin: { lat: 21.17, lon: 72.83 },
			},
			["Electrical"],
			{
				current: {
					holder: "Anita Sharma",
					lastFour: "4812",
					ifsc: "TEST0001234",
				},
				requests: [],
			},
			[],
			{
				history: [
					{
						id: "history-1",
						name: "Plumbing",
						status: "rejected",
						reason: "Capacity reached",
						createdAt: new Date("2026-03-01T00:00:00.000Z"),
						reviewedAt: new Date("2026-03-02T00:00:00.000Z"),
					},
					...Array.from({ length: 5 }, (_, index) => ({
						id: `history-${index + 2}`,
						name: `Requested category ${index + 2}`,
						status: "rejected",
						reason: null,
						createdAt: new Date("2026-02-01T00:00:00.000Z"),
						reviewedAt: new Date("2026-02-02T00:00:00.000Z"),
					})),
				],
				assigned: [
					{
						id: "service-1",
						name: "Electrical",
						isEnabled: true,
						disabledReason: null,
					},
				],
				subcategoryServices: Array.from({ length: 20 }, (_, index) => ({
					id: `subcategory-${index + 1}`,
					name: `Electrical service ${index + 1}`,
					categoryName: "Electrical",
					imageUrl: null,
					description: "Additional details for this service.",
					serviceChargePaise: 30000,
					coinsRequired: "3.00",
					isEnabled: true,
				})),
				eligible: true,
				available: [{ id: serviceId, name: "Carpentry" }],
			},
		] as const,
	};
	(
		globalThis as typeof globalThis & { __technicianUiFixture?: typeof fixture }
	).__technicianUiFixture = fixture;
	t.after(() => {
		delete (
			globalThis as typeof globalThis & {
				__technicianUiFixture?: typeof fixture;
			}
		).__technicianUiFixture;
	});

	const mocks: Plugin = {
		name: "technician-profile-ui-fixture",
		enforce: "pre",
		transform(_code, id) {
			const path = id.replaceAll("\\", "/").split("?")[0];
			if (path.endsWith("/src/server/auth/state.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export function getRouteEntry(auth) { return auth.status !== "authenticated" ? auth : { status: "authenticated", user: auth.user, profile: auth.technicianStatus, eligible: auth.canAccessTechnicianDashboard }; }
				export const getAuthState = createServerFn({ method: "GET" }).handler(async () => globalThis.__technicianUiFixture.auth);
				export const getSessionStatus = getAuthState;
			`;
			if (path.endsWith("/src/server/features/technician/profile-page.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const getTechnicianProfilePage = createServerFn({ method: "GET" }).handler(async () => globalThis.__technicianUiFixture.page);
			`;
			if (path.endsWith("/src/server/features/technician/profile.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const saveOwnTechnicianProfile = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
			`;
			if (path.endsWith("/src/server/features/technician/addressLookup.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const reverseGeocodeTechnicianPin = createServerFn({ method: "POST" }).validator(x => x).handler(async ({data}) => {
				if (data.lon < 72.82) await new Promise(resolve => setTimeout(resolve, 1800));
				return data.lon > 72.84 ? ({ status: "unavailable" }) : data.lat < 21.17 ? ({
					status: "found", displayName: "Market Square, Example Town, Region",
					address: { houseNumber: "", street: "", area: "Market Square", city: "Example Town", state: "", pincode: "123456" },
				}) : ({
					status: "found", displayName: "34 Test Lane, Pune",
					address: { houseNumber: "34", street: "Test Lane", area: "Test Area", city: "Pune", state: "", pincode: "411001" },
				}); });
			`;
			if (path.endsWith("/src/server/features/technician/contact-functions.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const requestTechnicianContactChange = createServerFn({ method: "POST" }).handler(async () => ({ devOtp: "123456" }));
				export const verifyTechnicianContactChange = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
			`;
			if (
				path.endsWith(
					"/src/server/features/technician/replacement-functions.ts",
				)
			)
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const requestBankChange = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
				export const getOwnBankChanges = createServerFn({ method: "GET" }).handler(async () => globalThis.__technicianUiFixture.page[2]);
				export const getAdminBankChanges = createServerFn({ method: "GET" }).handler(async () => []);
				export const reviewBankChange = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
				export const getOwnIdentityChanges = createServerFn({ method: "GET" }).handler(async () => []);
				export const getAdminIdentityChanges = createServerFn({ method: "GET" }).handler(async () => []);
				export const reviewIdentityChange = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
			`;
			if (path.endsWith("/src/server/features/technician/service-requests.ts"))
				return `
				import { createServerFn } from "@tanstack/react-start";
				export const getOwnServiceRequests = createServerFn({ method: "GET" }).handler(async () => globalThis.__technicianUiFixture.page[4]);
				export const submitServiceRequest = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
				export const getAdminServiceRequests = createServerFn({ method: "GET" }).handler(async () => ({ rows: [], pending: 0 }));
				export const getTechnicianServiceHistory = createServerFn({ method: "GET" }).handler(async () => []);
				export const reviewServiceRequest = createServerFn({ method: "POST" }).handler(async () => ({ success: true }));
			`;
		},
	};
	const vite = await createServer({
		configFile: false,
		resolve: { tsconfigPaths: true },
		plugins: [mocks, tailwindcss(), tanstackStart(), viteReact()],
		server: { host: "127.0.0.1", port: 0 },
	});
	t.after(() => vite.close());
	await vite.listen();
	const base = vite.resolvedUrls?.local[0];
	assert.ok(base);
	const dir = await mkdtemp(
		join(process.env.TEMP ?? ".", "technosys-technician-profile-ui-"),
	);
	const child = spawn(
		chrome,
		[
			"--headless",
			"--disable-gpu",
			"--no-sandbox",
			"--disable-background-networking",
			"--remote-debugging-port=0",
			"--remote-allow-origins=*",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
			`--user-data-dir=${dir}`,
			"about:blank",
		],
		{ stdio: ["ignore", "ignore", "pipe"] },
	);
	t.after(async () => {
		child.kill();
		await new Promise<void>((resolve) => {
			if (child.exitCode !== null) resolve();
			else {
				child.once("exit", () => resolve());
				setTimeout(resolve, 3000);
			}
		});
		await rm(dir, {
			recursive: true,
			force: true,
			maxRetries: 4,
			retryDelay: 300,
		});
	});
	const browserUrl = await new Promise<string>((resolve, reject) => {
		let output = "";
		const timeout = setTimeout(
			() => reject(new Error("Chrome debugging endpoint unavailable")),
			20_000,
		);
		child.stderr.on("data", (chunk) => {
			output += chunk.toString();
			const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(output);
			if (match) {
				clearTimeout(timeout);
				resolve(match[1]);
			}
		});
		child.once("exit", () => {
			clearTimeout(timeout);
			reject(new Error(`Chrome exited: ${output}`));
		});
	});
	const debuggerHttp = browserUrl
		.replace(/^ws:/, "http:")
		.replace(/\/devtools\/browser\/.*/, "");
	const target = (await (
		await fetch(`${debuggerHttp}/json/new?about:blank`, { method: "PUT" })
	).json()) as { webSocketDebuggerUrl: string };
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise<void>((resolve, reject) => {
		socket.onopen = () => resolve();
		socket.onerror = () => reject(new Error("Chrome connection failed"));
	});
	t.after(() => socket.close());
	let sequence = 0;
	const browserErrors: string[] = [];
	const pending = new Map<
		number,
		{ resolve: (value: any) => void; reject: (error: Error) => void }
	>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data));
		if (message.method === "Runtime.exceptionThrown")
			browserErrors.push(JSON.stringify(message.params.exceptionDetails));
		if (message.method === "Network.loadingFailed")
			browserErrors.push(JSON.stringify(message.params));
		const waiter = pending.get(message.id);
		if (!waiter) return;
		pending.delete(message.id);
		message.error
			? waiter.reject(new Error(message.error.message))
			: waiter.resolve(message.result);
	};
	async function call(method: string, params: object = {}): Promise<any> {
		const id = ++sequence;
		return new Promise((resolve, reject) => {
			pending.set(id, { resolve, reject });
			socket.send(JSON.stringify({ id, method, params }));
		});
	}
	async function evaluate(expression: string) {
		const result = await call("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
		});
		if (result.exceptionDetails)
			throw new Error(JSON.stringify(result.exceptionDetails));
		return result.result.value;
	}
	async function waitFor(expression: string) {
		assert.equal(
			await evaluate(
				`new Promise(resolve => { let n=0; const check=()=>{ if(${expression}) return resolve(true); if(++n>300) return resolve(false); setTimeout(check,50); }; check(); })`,
			),
			true,
			expression,
		);
	}
	async function clickButton(text: string, parent = "document") {
		assert.equal(
			await evaluate(
				`(() => { const button=[...${parent}.querySelectorAll('button')].find(item => item.textContent.trim().includes(${JSON.stringify(text)})); if (!button || button.disabled) return false; button.click(); return true; })()`,
			),
			true,
			`button available: ${text}`,
		);
	}
	await call("Page.enable");
	await call("Runtime.enable");
	await call("Network.enable");
	for (const [width, height] of [
		[1440, 900],
		[390, 844],
	]) {
		await call("Emulation.setDeviceMetricsOverride", {
			width,
			height,
			deviceScaleFactor: 1,
			mobile: width < 500,
		});
		await call("Page.navigate", {
			url: new URL("/technician/profile", base).href,
		});
		await waitFor(
			"document.querySelector('#account-summary-heading') && document.querySelector('#bank-details-heading')",
		);
		await waitFor(
			"[...document.querySelectorAll('button')].some(b => b.textContent.includes('Edit details') && Object.keys(b).some(k => k.startsWith('__reactProps$')))",
		);
		const dimensions = await evaluate(
			`(() => { const grid=document.querySelector('[aria-labelledby="personal-details-heading"]').parentElement; return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length }; })()`,
		);
		assert.ok(
			dimensions.scroll <= dimensions.width,
			`horizontal overflow at ${width}px: ${dimensions.scroll} > ${dimensions.width}`,
		);
		assert.equal(dimensions.columns, width >= 1024 ? 2 : 1);
		const text = await evaluate("document.body.innerText");
		assert.match(text, /Personal Details & Address/);
		assert.match(text, /Contact & Security/);
		assert.match(text, /My Services/);
		assert.match(text, /Bank Details/);
		assert.match(text, /Identity Proof/);
		const subcategoryPages = `document.querySelector('nav[aria-label="Subcategory pagination"]')`;
		const requestPages = `document.querySelector('nav[aria-label="Request history pagination"]')`;
		assert.match(await evaluate(`${subcategoryPages}.innerText`), /Page 1 of 5/);
		assert.match(await evaluate(`${requestPages}.innerText`), /Page 1 of 2/);
		await clickButton("Next", subcategoryPages);
		await waitFor(`${subcategoryPages}.innerText.includes('Page 2 of 5')`);
		assert.match(await evaluate("document.querySelector('#my-services-heading').closest('section').innerText"), /Electrical service 5/);
		assert.match(await evaluate(`${requestPages}.innerText`), /Page 1 of 2/);
		await clickButton("Next", requestPages);
		await waitFor(`${requestPages}.innerText.includes('Page 2 of 2')`);
		assert.match(await evaluate("document.querySelector('#service-request-history-heading').closest('section').innerText"), /Requested category 6/);
		assert.match(await evaluate(`${subcategoryPages}.innerText`), /Page 2 of 5/);
		assert.equal(await evaluate(`(() => {
			const bank = document.querySelector('#bank-details-heading').closest('section');
			const identity = document.querySelector('#identity-proof-heading').closest('section');
			return bank.nextElementSibling === identity && bank.getBoundingClientRect().left === identity.getBoundingClientRect().left;
		})()`), true);
		assert.match(text, /•••• •••• •••• 4812/);
		assert.match(text, /Technician account/i);
		assert.match(text, /Logout/);
		assert.match(await evaluate(`document.querySelector('header [title="Coin balance"]').innerText`), /20\.50/);
		assert.equal(await evaluate(`document.querySelector('header [title="Account status: active"] > [aria-hidden="true"]').classList.contains("bg-emerald-600")`), true);
		await clickButton("Edit details");
		const dialogState = await evaluate(
			`({ dialogs:[...document.querySelectorAll('dialog')].map(dialog => ({ open:dialog.open, text:dialog.innerText.slice(0,80) })), button:[...document.querySelectorAll('button')].find(item => item.textContent.includes('Edit details'))?.outerHTML })`,
		);
		try {
			await waitFor("document.querySelector('dialog[open] input[name=name]')");
		} catch {
			assert.fail(JSON.stringify({ dialogState, browserErrors }));
		}
		assert.equal(
			await evaluate(
				`document.querySelector('dialog[open]').scrollWidth <= document.querySelector('dialog[open]').clientWidth`,
			),
			true,
		);
		assert.equal(
			await evaluate(
				`document.querySelector('dialog[open]').contains(document.activeElement)`,
			),
			true,
		);
		await clickButton("Pick on map");
		await waitFor("document.querySelector('dialog[open] .leaflet-marker-icon')");
		await waitFor("document.body.innerText.includes('34 Test Lane, Pune')");
		const mapDialog = "document.querySelector('dialog[open] dialog[open]')";
		await clickButton("Cancel", mapDialog);
		assert.equal(await evaluate("document.querySelector('input[name=addressLine]').value"), "12 Garden Road");
		assert.equal(await evaluate("document.querySelector('input[name=pincode]').value"), "395009");
		await evaluate(`(() => { const input=document.querySelector('input[name=area]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'My edited area'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
		await clickButton("Pick on map");
		await waitFor("document.querySelector('dialog[open] .leaflet-marker-icon')");
		await evaluate(`(() => {
			const map = document.querySelector('.leaflet-container');
			const rect = map.getBoundingClientRect();
			map.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + rect.width / 3, clientY: rect.top + rect.height / 3 }));
		})()`);
		await waitFor(`${mapDialog} && ![...${mapDialog}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Confirm').disabled`);
		await clickButton("Confirm", mapDialog);
		await waitFor(`!${mapDialog}`);
		assert.equal(await evaluate("document.querySelector('input[name=addressLine]').value"), "34 Test Lane");
		assert.equal(await evaluate("document.querySelector('input[name=pincode]').value"), "411001");
		assert.equal(await evaluate("document.querySelector('input[name=city]').value"), "Pune");
		assert.equal(await evaluate("document.querySelector('input[name=state]').value"), "Gujarat");
		assert.equal(await evaluate("document.querySelector('input[name=area]').value"), "Test Area");
		await evaluate(`(() => {
			const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
			const area = document.querySelector('input[name=area]');
			setValue.call(area, 'My edited area');
			area.dispatchEvent(new Event('input', { bubbles: true }));
			for (const name of ['addressLine', 'city', 'pincode']) {
				const input = document.querySelector('input[name=' + name + ']');
				setValue.call(input, {addressLine: 'Test Lane, Pune, Region, 411000, India', city: 'Typo', pincode: '411000'}[name]);
				input.dispatchEvent(new Event('input', { bubbles: true }));
			}
		})()`);
		assert.equal(await evaluate("document.querySelector('input[name=city]').value"), "Typo");
		await clickButton("Pick on map");
		await waitFor(`${mapDialog}?.innerText.includes('34 Test Lane, Pune')`);
		await clickButton("Confirm", mapDialog);
		await waitFor(`!${mapDialog}`);
		assert.equal(await evaluate("document.querySelector('input[name=addressLine]').value"), "34 Test Lane");
		assert.equal(await evaluate("document.querySelector('input[name=city]').value"), "Pune");
		assert.equal(await evaluate("document.querySelector('input[name=pincode]').value"), "411001");
		assert.equal(await evaluate("document.querySelector('input[name=area]').value"), "My edited area");
		await clickButton("Pick on map");
		await waitFor(mapDialog);
		await waitFor("document.querySelector('.leaflet-container')");
		await evaluate(`(() => { const map=document.querySelector('.leaflet-container'); const rect=map.getBoundingClientRect(); map.dispatchEvent(new MouseEvent('click', {bubbles:true, clientX:rect.left+rect.width/2, clientY:rect.bottom-5})); })()`);
		await waitFor(`${mapDialog}?.innerText.includes('Market Square, Example Town, Region')`);
		await clickButton("Confirm", mapDialog);
		assert.equal(await evaluate("document.querySelector('input[name=addressLine]').value"), "Market Square");
		assert.equal(await evaluate("document.querySelector('input[name=city]').value"), "Example Town");
		assert.equal(await evaluate("document.querySelector('input[name=pincode]').value"), "123456");
		assert.equal(await evaluate("document.querySelector('input[name=area]').value"), "Market Square");
		assert.equal(await evaluate("document.querySelector('input[name=state]').value"), "Gujarat");
		assert.equal(await evaluate("document.querySelector('input[name=name]').value"), "Anita Sharma");
		await clickButton("Pick on map");
		await waitFor(mapDialog);
		await waitFor("document.querySelector('.leaflet-container')");
		await evaluate(`(() => { const map=document.querySelector('.leaflet-container'); const rect=map.getBoundingClientRect(); map.dispatchEvent(new MouseEvent('click', {bubbles:true, clientX:rect.left+5, clientY:rect.top+rect.height/2})); })()`);
		await evaluate("new Promise(resolve => setTimeout(resolve, 700))");
		await evaluate(`(() => { const map=document.querySelector('.leaflet-container'); const rect=map.getBoundingClientRect(); map.dispatchEvent(new MouseEvent('click', {bubbles:true, clientX:rect.right-5, clientY:rect.top+rect.height/2})); })()`);
		await waitFor("document.body.innerText.includes('Address unavailable for this pin')");
		await evaluate("new Promise(resolve => setTimeout(resolve, 1500))");
		assert.match(await evaluate(`${mapDialog}.innerText`), /Address unavailable for this pin/);
		await clickButton("Confirm", mapDialog);
		assert.equal(await evaluate("document.querySelector('input[name=city]').value"), "Example Town");
		assert.equal(await evaluate("document.querySelector('input[name=area]').value"), "Market Square");
		assert.match(await evaluate("document.body.innerText"), /Enter or check the address manually/);
		await clickButton("Pick on map");
		await waitFor(mapDialog);
		await clickButton("Clear pin", mapDialog);
		await clickButton("Confirm", mapDialog);
		await waitFor("document.body.innerText.includes('Map pin cleared.')");
		assert.equal(await evaluate("document.querySelector('input[name=addressLine]').value"), "Market Square");
		assert.equal(await evaluate("document.querySelector('input[name=pincode]').value"), "123456");
		await call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key: "Escape",
			code: "Escape",
			windowsVirtualKeyCode: 27,
		});
		await call("Input.dispatchKeyEvent", {
			type: "keyUp",
			key: "Escape",
			code: "Escape",
			windowsVirtualKeyCode: 27,
		});
		await waitFor("!document.querySelector('dialog[open]')");
		assert.equal(
			await evaluate("document.activeElement?.textContent?.includes('Edit details')"),
			true,
			"focus returns to the opener after Escape",
		);

		await clickButton("Change mobile");
		await waitFor("document.querySelector('dialog[open] input[type=tel]')");
		await evaluate(
			`(() => { const input=document.querySelector('dialog[open] input[type=tel]'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input,'9876543211'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`,
		);
		await clickButton(
			"Send verification code",
			"document.querySelector('dialog[open]')",
		);
		await waitFor(
			"document.querySelector('dialog[open] input[autocomplete=one-time-code]')",
		);
		assert.equal(
			await evaluate("!!document.querySelector('dialog[open]')"),
			true,
			"OTP step remains in the same modal",
		);
		assert.match(
			await evaluate("document.querySelector('dialog[open]').innerText"),
			/Development code: 123456/,
		);
		await clickButton("Cancel", "document.querySelector('dialog[open]')");
		await waitFor("!document.querySelector('dialog[open]')");

		await clickButton("Request replacement", "document.querySelector('[aria-labelledby=\"bank-details-heading\"]')");
		await waitFor(
			"document.querySelector('dialog[open] input[name=accountHolderName]')",
		);
		await clickButton("Cancel", "document.querySelector('dialog[open]')");
		await waitFor("!document.querySelector('dialog[open]')");

		await clickButton("Request replacement", "document.querySelector('[aria-labelledby=\"identity-proof-heading\"]')");
		await waitFor(
			"document.querySelector('dialog[open] input[name=document]')",
		);
		await clickButton("Cancel", "document.querySelector('dialog[open]')");
		await waitFor("!document.querySelector('dialog[open]')");

		await clickButton("Request a service");
		await waitFor(
			`document.querySelector(${JSON.stringify(`dialog[open] select option[value="${serviceId}"]`)})`,
		);
		await evaluate(
			`(() => { const select=document.querySelector('dialog[open] select'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(select,${JSON.stringify(serviceId)}); select.dispatchEvent(new Event('change',{bubbles:true})); })()`,
		);
		await clickButton(
			"Submit request",
			"document.querySelector('dialog[open]')",
		);
		await waitFor(
			"!document.querySelector('dialog[open]') && document.body.innerText.includes('Service request submitted.')",
		);
	}
	Object.assign(fixture.page[2], {
		requests: [{ id: "bank-pending", status: "pending", holder: "Anita", lastFour: "1234", ifsc: "TEST0001234", createdAt: new Date(), reason: null }],
	});
	Object.assign(fixture.page, {
		3: [{ id: "identity-pending", status: "pending", isCurrent: false, createdAt: new Date(), reason: null }],
	});
	await call("Page.navigate", { url: new URL("/technician/profile", base).href });
	await waitFor("document.body?.innerText.includes('A bank replacement is awaiting admin review.')");
	assert.equal(await evaluate(
		`[...document.querySelectorAll('[aria-labelledby="bank-details-heading"] button, [aria-labelledby="identity-proof-heading"] button')].filter(b => b.textContent.includes('Request replacement')).every(b => b.disabled)`,
	), true);
	assert.match(await evaluate("document.body.innerText"), /An identity replacement is awaiting admin review/);
	Object.assign(fixture.auth.technicianStatus, { activeStatus: "suspended", suspensionReason: "Review required" });
	Object.assign(fixture.page[4], { eligible: false });
	await call("Page.navigate", { url: new URL("/technician/profile", base).href });
	await waitFor("document.body?.innerText.includes('Profile is read-only.')");
	assert.equal(await evaluate(`document.querySelector('header [title="Account status: suspended"] > [aria-hidden="true"]').classList.contains("bg-rose-600")`), true);
	assert.match(await evaluate("document.body.innerText"), /Review required/);
	assert.equal(await evaluate(
		`[...document.querySelectorAll('button')].some(b => ['Edit details','Change mobile','Change email','Request replacement','Request a service','Change photo'].includes(b.textContent.trim()))`,
	), false);
});

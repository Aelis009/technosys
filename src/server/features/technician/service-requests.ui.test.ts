import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { createServer, type Plugin } from "vite";

const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
test("technician detail route keeps account and controls first, and pending application actions in the summary", () => {
	const route = readFileSync("src/routes/admin.technicians_.$technicianId.tsx", "utf8");
	const summary = route.indexOf("<header ");
	const pending = route.indexOf('{request.status === "pending" &&', summary);
	const account = route.indexOf(">Account details</h2>", pending);
	const controls = route.indexOf("<TechnicianControls ", account);
	const services = route.indexOf("<ServiceRequestReview ", controls);
	assert.ok(summary >= 0 && pending > summary && account > pending && controls > account && services > controls);
	assert.ok(route.indexOf("</header>", pending) < account);
	assert.ok(route.includes("lg:grid-cols-2") && !route.includes(">Application review</h2>"));
	assert.ok(route.includes("Approve application") && route.includes("Reject application"));
	assert.ok(!route.includes("request.reviewer") && !route.includes("request.reviewedAt"));
	assert.ok(route.includes('className="min-w-0 space-y-5"'), "lower sections should use independent columns");
});
test("service request components render and validate at laptop and mobile widths", { skip: existsSync(chrome) ? undefined : "Chrome unavailable" }, async (t) => {
	const fixture: Plugin = {
		name: "service-ui-fixture", enforce: "pre",
		configureServer(server) {
			server.middlewares.use("/api/admin", (_req, res) => {
				res.setHeader("content-type", "image/png");
				res.end(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=", "base64"));
			});
			server.middlewares.use("/service-fixture", (_req, res) => {
				res.setHeader("content-type", "text/html");
				res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script></head><body><div id="root"></div><script type="module" src="/service-fixture-entry.tsx"></script></body></html>');
			});
		},
		resolveId(id) {
			if (id === "/service-fixture-entry.tsx") return "\0service-fixture-entry.tsx";
			if (id === "#/server/features/admin/technician-controls") return "\0mock-technician-controls";
			if (id === "#/server/features/technician/replacement-functions") return "\0mock-replacements";
		},
		load(id) {
			if (id === "\0mock-technician-controls") return `
				export async function getTechnicianControlHistory() { return []; }
				export async function changeTechnicianControl({ data }) {
					window.controlWrites.push(data);
					if (window.controlMode === "throw") throw new Error("mock write failure");
					if (window.controlMode === "stale") return { success: false };
					return { success: true };
				}
			`;
			if (id === "\0mock-replacements") return `export async function reviewIdentityChange() { return { success: true }; }`;
			if (id !== "\0service-fixture-entry.tsx") return;
			return `
				import React from "react";
				import { createRoot } from "react-dom/client";
				import "/src/styles.css";
				import { ServiceRequests } from "/src/features/technician/ServiceRequests.tsx";
				import { ServiceRequestReview } from "/src/features/admin/technicians/ServiceRequestReview.tsx";
				import { TechnicianControls } from "/src/features/admin/technicians/TechnicianControls.tsx";
				import { IdentityThumbnail } from "/src/features/admin/technicians/IdentityThumbnail.tsx";
				import { IdentityChangeReview } from "/src/features/admin/technicians/IdentityChangeReview.tsx";
				const id="00000000-0000-4000-8000-000000000002";
				const grantId="00000000-0000-4000-8000-000000000003";
				window.controlWrites=[]; window.controlNotifications=[]; window.controlMode="success"; window.refreshFails=false; window.refreshCount=0;
				const refresh=async()=>{window.refreshCount++; if(window.refreshFails) throw new Error("mock refresh failure")};
				const notify=(type,message)=>window.controlNotifications.push({type,message});
				const history=[{id,name:"Electrical",status:"pending",reason:null,createdAt:new Date(),reviewedAt:null,reviewedBy:null},{id:"reviewed",name:"Cooling",status:"approved",reason:null,createdAt:new Date(),reviewedAt:new Date(),reviewedBy:"reviewer-secret-uuid"}];
				const common={technicianId:id,technicianName:"Alex",status:"approved",suspensionReason:null,archiveReason:null,history:[],refresh,notify};
				createRoot(document.getElementById("root")).render(React.createElement("main",{style:{maxWidth:800,margin:"auto",padding:16}},React.createElement(ServiceRequests,{data:{history,assigned:[{id,name:"Plumbing",isEnabled:false,disabledReason:"Safety"}],available:[{id,name:"Electrical"}],subcategoryServices:[],eligible:true},refresh:async()=>{},notify:()=>{}}),React.createElement(ServiceRequestReview,{technicianId:id,assignments:["Plumbing"],history,refresh:async()=>{},notify:()=>{}}),React.createElement(TechnicianControls,{...common,activeStatus:"active",archivedAt:null,grants:[{id:grantId,name:"Plumbing",isEnabled:false,disabledReason:"Safety"},{id:"enabled",name:"Cooling",isEnabled:true,disabledReason:null}]}),React.createElement(TechnicianControls,{...common,activeStatus:"suspended",archivedAt:null,grants:[]}),React.createElement(TechnicianControls,{...common,activeStatus:"active",archivedAt:new Date(),grants:[]}),React.createElement(IdentityThumbnail,{url:"/api/admin/technician-documents/current",label:"Current identity proof"}),React.createElement("ul",null,React.createElement(IdentityChangeReview,{change:{id:"pending",status:"pending",isCurrent:false,reason:null},refresh,notify}),React.createElement(IdentityChangeReview,{change:{id:"approved",status:"approved",isCurrent:true,reason:null},refresh,notify}))));
				setTimeout(()=>{const buttons=[...document.querySelectorAll("button")]; buttons.find(b=>b.textContent.trim()==="Reject")?.click(); buttons.find(b=>b.textContent.trim()==="Archive technician")?.click(); setTimeout(()=>{const dialog=document.querySelector("dialog[open]"); const focused=dialog?.contains(document.activeElement); dialog?.querySelector('button[type="submit"]')?.click(); setTimeout(()=>{const controlValidation=dialog?.innerText.includes("Enter a reason."); dialog?.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); setTimeout(()=>{document.body.setAttribute("data-check", JSON.stringify({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,validation:document.body.innerText.includes("Enter a rejection reason."), controlValidation, focused, closed:!document.querySelector("dialog[open]"), services:document.body.innerText.includes("My Services"), history:document.body.innerText.includes("Service requests"), assigned:document.body.innerText.includes("Plumbing"), disabled:document.body.innerText.includes("Disabled") && document.body.innerText.includes("Safety")}));},100)},100)},200)},500);
			`;
		},
	};
	const vite = await createServer({ configFile: false, resolve: { tsconfigPaths: true }, plugins: [fixture, tailwindcss(), tanstackStart(), viteReact()], server: { host: "127.0.0.1", port: 0 } });
	t.after(() => vite.close()); await vite.listen();
	const base = vite.resolvedUrls?.local[0]; assert.ok(base);
	const dir = await mkdtemp(join(process.env.TEMP ?? ".", "technosys-service-ui-"));
	const child = spawn(chrome, ["--headless", "--disable-gpu", "--no-sandbox", "--disable-background-networking", "--remote-debugging-port=0", "--remote-allow-origins=*", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", `--user-data-dir=${dir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
	t.after(async () => { child.kill(); await new Promise<void>((resolve) => { if (child.exitCode !== null) resolve(); else { child.once("exit", () => resolve()); setTimeout(resolve, 3000); } }); await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 }); });
	const browserUrl = await new Promise<string>((resolve, reject) => {
		let output = "";
		const timeout = setTimeout(() => reject(new Error("Chrome debugging endpoint unavailable")), 20000);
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
	socket.onmessage = (event) => { const msg = JSON.parse(String(event.data)); const waiter = pending.get(msg.id); if (!waiter) return; pending.delete(msg.id); msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result); };
	async function call(method: string, params: object = {}): Promise<any> { const id = ++sequence; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); }); }
	await call("Page.enable");
	for (const width of [1440, 390]) {
		await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
		await call("Page.navigate", { url: new URL("/service-fixture", base).href });
		const result = await call("Runtime.evaluate", { expression: `new Promise(resolve=>{let n=0;const check=()=>{const v=document.body?.getAttribute("data-check"); if(v)return resolve(JSON.parse(v)); if(++n>200)return resolve(null); setTimeout(check,100)};check()})`, awaitPromise: true, returnByValue: true });
		const data = result.result.value;
		assert.ok(data, `fixture completed at ${width}`);
		assert.ok(data.width <= width && data.width >= width - 20, `unexpected viewport width ${data.width}`);
		assert.ok(data.scroll <= data.width, `overflow at ${width}: ${data.scroll} > ${data.width}`);
		assert.ok(data.services && data.history && data.assigned && data.validation && data.controlValidation && data.disabled && data.focused && data.closed);
		const styleSetup = await call("Runtime.evaluate", {returnByValue:true, expression:`(() => {
			const names=["Archive technician","Suspend technician","Disable service","Re-enable service","Lift suspension","Restore technician"];
			const buttons=[...document.querySelectorAll("button")].filter(b=>!b.closest("dialog") && names.includes(b.textContent.trim()));
			buttons.forEach((b,i)=>b.dataset.contrastIndex=String(i));
			const canvas=document.createElement("canvas"); canvas.width=canvas.height=1; const ctx=canvas.getContext("2d");
			const rgb=c=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4})};
			window.controlContrast=b=>{const s=getComputedStyle(b), f=rgb(s.color),g=rgb(s.backgroundColor), lum=v=>0.2126*v[0]+0.7152*v[1]+0.0722*v[2],a=lum(f),z=lum(g);return {label:b.textContent.trim(),color:s.color,background:s.backgroundColor,ratio:(Math.max(a,z)+0.05)/(Math.min(a,z)+0.05)}};
			return {count:buttons.length, labels:buttons.map(b=>b.textContent.trim()), reviewerVisible:document.querySelector("#service-request-reviewed").innerText.includes("reviewer-secret-uuid"), reviewedDate:document.querySelector("#service-request-reviewed").innerText.includes("Reviewed")};
		})()`});
		const styles = styleSetup.result.value;
		assert.ok(!styles.reviewerVisible && styles.reviewedDate);
		for (const label of ["Archive technician", "Suspend technician", "Disable service", "Re-enable service", "Lift suspension", "Restore technician"]) assert.ok(styles.labels.includes(label), label);
		await call("DOM.enable"); await call("CSS.enable");
		const documentNode = await call("DOM.getDocument");
		for (let i = 0; i < styles.count; i++) {
			const selector = `[data-contrast-index="${i}"]`;
			const { nodeId } = await call("DOM.querySelector", { nodeId: documentNode.root.nodeId, selector });
			for (const state of ["rest", "focus", "hover", "disabled"]) {
				await call("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: state === "hover" ? ["hover"] : state === "focus" ? ["focus", "focus-visible"] : [] });
				const sampled = await call("Runtime.evaluate", { returnByValue: true, expression: `(() => {const b=document.querySelector(${JSON.stringify(selector)}); b.disabled=${state === "disabled"}; const value=window.controlContrast(b); b.disabled=false; return value})()` });
				assert.ok(sampled.result.value.ratio >= 4.5, `${state}: ${JSON.stringify(sampled.result.value)}`);
			}
			await call("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
		}
		const interaction = await call("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
			const wait = () => new Promise(r => setTimeout(r, 150));
			const button = (root, text) => [...root.querySelectorAll("button")].find(b => b.textContent.trim() === text);
			const open = async (text) => { const trigger = button(document, text); trigger.focus(); trigger.click(); await wait(); return trigger; };
			const dialog = () => document.querySelector("dialog[open]");
			const confirm = async () => { dialog().querySelector('button[type="submit"]').click(); await wait(); };
			const results = {};
			const trigger = await open("Re-enable service");
			results.cancelDescription = dialog().innerText.includes("Plumbing") && dialog().innerText.includes("Alex");
			results.cancelNoWriteBefore = window.controlWrites.length === 0;
			button(dialog(), "Cancel").click(); await wait();
			results.cancelClosed = !dialog();
			results.cancelFocus = document.activeElement === trigger;
			results.cancelNoWriteAfter = window.controlWrites.length === 0 && window.refreshCount === 0;

			await open("Re-enable service");
			await confirm();
			results.success = { writes: [...window.controlWrites], refreshCount: window.refreshCount, closed: !dialog(), notifications: [...window.controlNotifications] };

			window.controlMode = "throw"; window.controlNotifications = [];
			await open("Archive technician");
			const textarea = dialog().querySelector("textarea");
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea, "Safety");
			textarea.dispatchEvent(new Event("input", {bubbles:true})); await wait();
			await confirm();
			results.failure = { writes: [...window.controlWrites], refreshCount: window.refreshCount, open: !!dialog(), error: dialog()?.innerText, notifications: [...window.controlNotifications] };
			button(dialog(), "Cancel").click(); await wait();

			window.controlMode = "success"; window.refreshFails = true; window.controlNotifications = [];
			await open("Re-enable service");
			await confirm();
			results.refreshFailure = { writes: [...window.controlWrites], refreshCount: window.refreshCount, closed: !dialog(), notifications: [...window.controlNotifications] };
			return results;
		})()` });
		const checks = interaction.result.value;
		assert.ok(checks, `confirmation fixture completed at ${width}: ${JSON.stringify(interaction.exceptionDetails)}`);
		assert.ok(checks.cancelDescription && checks.cancelNoWriteBefore && checks.cancelNoWriteAfter && checks.cancelClosed && checks.cancelFocus, JSON.stringify(checks));
		assert.deepEqual(checks.success.writes, [{ technicianId: "00000000-0000-4000-8000-000000000002", action: "enable_service", grantId: "00000000-0000-4000-8000-000000000003", reason: "" }]);
		assert.equal(checks.success.refreshCount, 1);
		assert.ok(checks.success.closed && checks.success.notifications.some((n: any) => n.type === "success"));
		assert.equal(checks.failure.writes.length, 2);
		assert.deepEqual(checks.failure.writes[1], { technicianId: "00000000-0000-4000-8000-000000000002", action: "archive", reason: "Safety" });
		assert.equal(checks.failure.refreshCount, 1);
		assert.ok(checks.failure.open && checks.failure.error.includes("Unable to archive technician") && checks.failure.notifications.some((n: any) => n.type === "error"));
		assert.equal(checks.refreshFailure.writes.length, 3, "refresh failure must not retry the mutation");
		assert.equal(checks.refreshFailure.refreshCount, 2);
		assert.ok(checks.refreshFailure.closed && checks.refreshFailure.notifications.some((n: any) => n.type === "error" && n.message.includes("completed, but the page could not be refreshed")), JSON.stringify(checks.refreshFailure));
		await call("Runtime.evaluate", { expression: `document.querySelector('[aria-label="Open Current identity proof"]').focus()` });
		await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
		await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
		const preview = await call("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
			const wait=()=>new Promise(r=>setTimeout(r,150)); await wait();
			const trigger=document.querySelector('[aria-label="Open Current identity proof"]');
			let dialog=document.querySelector("dialog[open]");
			const result={opened:!!dialog, url:dialog?.querySelector("img")?.getAttribute("src"), focus:dialog?.contains(document.activeElement)};
			dialog?.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); await wait();
			result.escapeClosed=!document.querySelector("dialog[open]"); result.restored=document.activeElement===trigger;
			const pending=document.querySelector('[aria-label="Open Private identity replacement proof"]');
			result.pendingCount=document.querySelectorAll('[aria-label="Open Private identity replacement proof"]').length;
			result.pendingActions=!!pending?.closest("li")?.querySelector("textarea") && [...pending.closest("li").querySelectorAll("button")].some(b=>b.textContent.trim()==="Approve");
			pending?.click(); await wait(); dialog=document.querySelector("dialog[open]");
			result.pendingUrl=dialog?.querySelector("img")?.getAttribute("src");
			[...dialog.querySelectorAll("button")].find(b=>b.textContent.trim()==="Close").click(); await wait();
			result.closeClosed=!document.querySelector("dialog[open]");
			return result;
		})()` });
		const image = preview.result.value;
		assert.ok(image?.opened && image.focus && image.escapeClosed && image.restored && image.closeClosed && image.pendingActions, JSON.stringify(preview));
		assert.equal(image.url, "/api/admin/technician-documents/current");
		assert.equal(image.pendingUrl, "/api/admin/technician-identity-replacements/pending");
		assert.equal(image.pendingCount, 1, "approved history must not duplicate the proof thumbnail");
	}
});

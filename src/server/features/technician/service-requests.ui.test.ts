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
test("service request components render and validate at laptop and mobile widths", { skip: existsSync(chrome) ? undefined : "Chrome unavailable" }, async (t) => {
	const fixture: Plugin = {
		name: "service-ui-fixture", enforce: "pre",
		configureServer(server) {
			server.middlewares.use("/service-fixture", (_req, res) => {
				res.setHeader("content-type", "text/html");
				res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script></head><body><div id="root"></div><script type="module" src="/service-fixture-entry.tsx"></script></body></html>');
			});
		},
		resolveId(id) { if (id === "/service-fixture-entry.tsx") return "\0service-fixture-entry.tsx"; },
		load(id) {
			if (id !== "\0service-fixture-entry.tsx") return;
			return `
				import React from "react";
				import { createRoot } from "react-dom/client";
				import "/src/styles.css";
				import { ServiceRequests } from "/src/features/technician/ServiceRequests.tsx";
				import { ServiceRequestReview } from "/src/features/admin/technicians/ServiceRequestReview.tsx";
				import { TechnicianControls } from "/src/features/admin/technicians/TechnicianControls.tsx";
				const id="00000000-0000-4000-8000-000000000002";
				const history=[{id,name:"Electrical",status:"pending",reason:null,createdAt:new Date(),reviewedAt:null,reviewedBy:null}];
				createRoot(document.getElementById("root")).render(React.createElement("main",{style:{maxWidth:800,margin:"auto",padding:16}},React.createElement(ServiceRequests,{data:{history,assigned:[{id,name:"Plumbing",isEnabled:false,disabledReason:"Safety"}],available:[{id,name:"Electrical"}],eligible:true},refresh:async()=>{},notify:()=>{}}),React.createElement(ServiceRequestReview,{technicianId:id,assignments:["Plumbing"],history,refresh:async()=>{},notify:()=>{}}),React.createElement(TechnicianControls,{technicianId:id,status:"approved",activeStatus:"active",suspensionReason:null,archivedAt:null,archiveReason:null,grants:[{id,name:"Plumbing",isEnabled:false,disabledReason:"Safety"}],history:[],refresh:async()=>{},notify:()=>{}})));
				setTimeout(()=>{const buttons=[...document.querySelectorAll("button")]; buttons.find(b=>b.textContent.trim()==="Reject")?.click(); buttons.find(b=>b.textContent.trim()==="Archive technician")?.click(); setTimeout(()=>{document.body.setAttribute("data-check", JSON.stringify({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,validation:document.body.innerText.includes("Enter a rejection reason."), controlValidation:document.body.innerText.includes("Enter a reason."), services:document.body.innerText.includes("My Services"), history:document.body.innerText.includes("Request history"), assigned:document.body.innerText.includes("Plumbing"), disabled:document.body.innerText.includes("Disabled") && document.body.innerText.includes("Safety")}));},200)},500);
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
		assert.ok(data.services && data.history && data.assigned && data.validation && data.controlValidation && data.disabled);
	}
});

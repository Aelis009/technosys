// Node 22+: node scripts/perf-home.mjs http://localhost:3100 http://localhost:4173
// Set CHROME_PATH if Chrome is installed somewhere else.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const browser = process.env.CHROME_PATH ?? (process.platform === "win32"
	? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
	: "google-chrome");
for (const url of process.argv.slice(2)) {
	const profile = await mkdtemp(join(tmpdir(), "technosys-perf-"));
	const chrome = spawn(browser, [
		"--headless", "--disable-background-networking", "--no-first-run",
		"--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
	], { stdio: ["ignore", "ignore", "pipe"] });
	const closed = new Promise((resolve) => chrome.once("close", resolve));
	try {
		const endpoint = await new Promise((resolve, reject) => {
			chrome.once("error", reject);
			chrome.once("close", () => reject(Error("Chrome closed before starting")));
			createInterface({ input: chrome.stderr }).on("line", (line) => {
				const match = /DevTools listening on (ws:\S+)/.exec(line);
				if (match) resolve(new URL(match[1]).port);
			});
		});
		const [page] = await fetch(`http://127.0.0.1:${endpoint}/json/list`).then((r) => r.json());
		const socket = new WebSocket(page.webSocketDebuggerUrl);
		try {
			await new Promise((resolve, reject) => {
				socket.addEventListener("open", resolve, { once: true });
				socket.addEventListener("error", reject, { once: true });
			});
			let id = 0;
			const pending = new Map();
			let loaded;
			const requests = [];
			const localErrors = [];
			const exceptions = [];
			socket.addEventListener("message", (event) => {
				const message = JSON.parse(event.data);
				if (message.id) {
					const [resolve, reject] = pending.get(message.id);
					pending.delete(message.id);
					if (message.error) reject(Error(message.error.message));
					else resolve(message.result);
				}
				if (message.method === "Page.loadEventFired") loaded?.();
				if (message.method === "Network.requestWillBeSent") {
					requests.push([message.params.type, message.params.request.url]);
				}
				if (message.method === "Network.responseReceived") {
					const { status, url: resource } = message.params.response;
					if (status >= 400 && new URL(resource).origin === new URL(url).origin)
						localErrors.push({ status, path: new URL(resource).pathname });
				}
				if (message.method === "Runtime.exceptionThrown") {
					exceptions.push(message.params.exceptionDetails.text);
				}
			});
			const send = (method, params) => new Promise((resolve, reject) => {
				pending.set(++id, [resolve, reject]);
				socket.send(JSON.stringify({ id, method, params }));
			});
			socket.addEventListener("close", () => {
				for (const [, reject] of pending.values())
					reject(Error("Chrome disconnected"));
				pending.clear();
			});
			await send("Page.enable");
			await send("Network.enable");
			await send("Runtime.enable");
			await send("Network.setCacheDisabled", { cacheDisabled: true });
			const loadEvent = new Promise((resolve) => { loaded = resolve; });
			const timeout = setTimeout(() => socket.close(), 90_000);
			try {
				const disconnected = new Promise((_, reject) => {
					socket.addEventListener("close", () => reject(Error("Chrome disconnected or navigation timed out")), { once: true });
				});
				const navigation = await Promise.race([
					send("Page.navigate", { url }),
					disconnected,
				]);
				if (navigation.errorText) throw Error(navigation.errorText);
				await Promise.race([loadEvent, disconnected]);
				const { result } = await send("Runtime.evaluate", {
					expression: `new Promise((resolve) => {
						const deadline = performance.now() + 15000;
						const capture = () => {
							if (!window.__TSR_ROUTER__ && performance.now() < deadline) {
								setTimeout(capture, 50);
								return;
							}
							resolve(JSON.stringify({title:document.title, routerReady:!!window.__TSR_ROUTER__, ...Object.fromEntries(
						["responseStart","domContentLoadedEventEnd","loadEventStart"].map(
							key=>[key, Math.round(performance.getEntriesByType("navigation")[0][key])]
						))}));
						};
						capture();
					})`,
					awaitPromise: true,
					returnByValue: true,
				});
				const local = requests.filter(([, resource]) => resource.startsWith(new URL(url).origin + "/"));
				console.log(JSON.stringify({
					url, ...JSON.parse(result.value),
					localRequests: local.length,
					scripts: local.filter(([type]) => type === "Script").length,
					routeModules: local.filter(([, resource]) => resource.includes("/src/routes/")).length,
					localErrors,
					exceptions,
				}));
			} finally {
				clearTimeout(timeout);
			}
		} finally {
			socket.close();
		}
	} finally {
		chrome.kill();
		await closed;
		await rm(profile, { recursive: true, force: true, maxRetries: 5 });
	}
}

import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { getAvailabilityClock } from "#/features/technician/availabilitySchedule";

const databaseUrl = process.env.TECHNOSYS_BOOKING_BROWSER_DB;
const browserModule = process.env.TECHNOSYS_BOOKING_PLAYWRIGHT;
const chrome = process.env.TECHNOSYS_TEST_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const builtServer = resolve("dist/server/server.js");

test("booking browser journey verifies dispatch, payment, participant privacy, chat and coin purchases", {
	skip: databaseUrl && browserModule && existsSync(chrome) && existsSync(builtServer)
		? undefined : "Requires the production build, a disposable PostgreSQL database, Playwright and Chrome",
	timeout: 180_000,
}, async (t) => {
	const connection = new URL(databaseUrl!);
	assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(connection.hostname));
	assert.match(connection.pathname, /^\/technosys_booking_test_[a-z0-9_]+$/);
	const pool = new pg.Pool({ connectionString: connection.href });
	t.after(() => pool.end());
	const empty = await pool.query("select to_regclass('public.users') as users");
	assert.equal(empty.rows[0].users, null, "Refusing to migrate a non-empty test database");
	const directory = new URL("../../../../drizzle/", import.meta.url);
	for (const file of (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort()) {
		await pool.query(await readFile(new URL(file, directory), "utf8"));
	}
	const razorpaySecret = "mock-provider-key";
	const webhookSecret = "mock-booking-webhook";
	for (const [key, value] of Object.entries({
		DATABASE_URL: connection.href,
		REALTIME_DATABASE_URL: "",
		JWT_SECRET: "booking-browser-fixture-not-a-real-secret",
		OTP_SECRET: "booking-browser-fixture-not-a-real-otp-key",
		RAZORPAY_KEY_ID: "rzp_test_BrowserFixture",
		RAZORPAY_KEY_SECRET: razorpaySecret,
		RAZORPAY_WEBHOOK_SECRET: "",
		RAZORPAY_BOOKING_WEBHOOK_SECRET: webhookSecret,
		RAZORPAY_BOOKING_CHECKOUT_ENABLED: "1",
		SMTP_HOST: "fixture.invalid",
		SMTP_USER: "fixture",
		SMTP_PASS: "fixture",
		EMAIL_FROM: "mailer@example.invalid",
	})) {
		const previous = process.env[key];
		process.env[key] = value;
		t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
	}

	let order: { id: string; amount: number; currency: string; receipt: string } | undefined;
	const walletOrders = new Map<string, { amount: number; currency: string; receipt: string }>();
	const capturedWalletOrders = new Set<string>();
	let orderPosts = 0;
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, options) => {
		const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
		if (url.hostname !== "api.razorpay.com") return originalFetch(input, options);
		if (url.pathname === "/v1/orders" && options?.method === "POST") {
			orderPosts++;
			const details = JSON.parse(String(options.body));
			if (details.receipt.startsWith("booking_")) {
				order = { ...details, id: "order_Browser" };
				return Response.json(order);
			}
			const id = `order_Wallet${walletOrders.size + 1}`;
			walletOrders.set(id, details);
			return Response.json({ ...details, id });
		}
		if (url.pathname === "/v1/payments/pay_Browser" && order) {
			return Response.json({ id: "pay_Browser", order_id: order.id, amount: order.amount, currency: "INR", status: "captured", amount_refunded: 0 });
		}
		const walletId = /^\/v1\/(?:orders\/order_Wallet(\d+)\/payments|payments\/pay_Wallet(\d+))$/.exec(url.pathname);
		if (walletId) {
			const index = walletId[1] ?? walletId[2];
			const orderId = `order_Wallet${index}`;
			const details = walletOrders.get(orderId);
			assert.ok(details);
			const payment = { id: `pay_Wallet${index}`, order_id: orderId, amount: details.amount, currency: "INR", status: "captured", amount_refunded: 0 };
			if (walletId[1]) return Response.json({ items: capturedWalletOrders.has(orderId) ? [payment] : [] });
			return Response.json(payment);
		}
		throw new Error(`Unexpected Razorpay test request: ${url.pathname}`);
	};
	t.after(() => { globalThis.fetch = originalFetch; });

	const bookingEmails: {
		to: string; subject: string; text: string;
		attachments?: { filename: string; content: Buffer; contentType: string }[];
	}[] = [];
	const mailFixtureKey = "__technosysBookingTestEmails";
	Object.assign(globalThis, { [mailFixtureKey]: bookingEmails });
	const mockMailer = `export function createTransport() {
		return { async sendMail(message) {
			globalThis[${JSON.stringify(mailFixtureKey)}].push(message);
			return { accepted: [message.to] };
		} };
	}`;
	const mailHook = registerHooks({
		resolve(specifier, context, nextResolve) {
			if (specifier === "nodemailer") {
				return { url: `data:text/javascript,${encodeURIComponent(mockMailer)}`, shortCircuit: true };
			}
			return nextResolve(specifier, context);
		},
	});
	t.after(() => {
		mailHook.deregister();
		Reflect.deleteProperty(globalThis, mailFixtureKey);
	});
	const { default: app } = await import(pathToFileURL(builtServer).href);
	const browserStreams = new Map<string, () => void>();
	const server = createServer(async (incoming, outgoing) => {
		const lifetime = new AbortController();
		outgoing.once("close", () => lifetime.abort());
		try {
			const url = new URL(incoming.url ?? "/", `http://${incoming.headers.host}`);
			if (/^\/assets\/[\w.-]+$/.test(url.pathname) || url.pathname === "/Brandlogo.png") {
				const extension = url.pathname.split(".").at(-1);
				const mime = extension === "js" ? "text/javascript" : extension === "css" ? "text/css" : "image/png";
				outgoing.setHeader("content-type", mime);
				outgoing.end(await readFile(resolve("dist/client", `.${url.pathname}`)));
				return;
			}
			const chunks: Buffer[] = [];
			for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
			const response: Response = await app.fetch(new Request(url, {
				method: incoming.method,
				headers: incoming.headers as Record<string, string>,
				body: chunks.length ? Buffer.concat(chunks) : undefined,
				signal: url.pathname === "/api/events" ? lifetime.signal : undefined,
			}));
			outgoing.writeHead(response.status, Object.fromEntries(response.headers));
			if (response.body && url.pathname === "/api/events") {
				const cookie = incoming.headers.cookie;
				if (cookie) {
					const disconnect = () => outgoing.destroy();
					browserStreams.set(cookie, disconnect);
					outgoing.once("close", () => {
						if (browserStreams.get(cookie) === disconnect) browserStreams.delete(cookie);
					});
				}
				outgoing.flushHeaders();
				await pipeline(Readable.from(response.body), outgoing, { signal: lifetime.signal });
			} else {
				outgoing.end(Buffer.from(await response.arrayBuffer()));
			}
		} catch (error) {
			if (lifetime.signal.aborted) return;
			console.error(error);
			if (!outgoing.headersSent) outgoing.writeHead(500);
			outgoing.end();
		}
	});
	await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
	const address = server.address();
	assert.ok(address && typeof address === "object");
	const origin = `http://127.0.0.1:${address.port}`;
	const { chromium } = await import(pathToFileURL(browserModule!).href);
	const browser = await chromium.launch({ executablePath: chrome, headless: true });
	t.after(async () => {
		await browser.close();
		await new Promise<void>((closed, reject) => server.close((error) => error ? reject(error) : closed()));
	});

	type Role = "admin" | "customer" | "technician";
	const browserErrors: string[] = [];
	const failedLocalRequests = new Set<string>();
	const audit = process.env.TECHNOSYS_BOOKING_AUDIT === "1";
	const median = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
	function recordTiming(label: string, started: number) {
		if (audit) t.diagnostic(`ACTION ${label}: ${Math.round(performance.now() - started)} ms`);
	}

	async function seedUser(role: Role, name: string, pin = "395001") {
		const { rows: [user] } = await pool.query(
			`insert into users(account_type,name,mobile,email,is_mobile_verified,is_email_verified)
				values ($1,$2,$3,$4,true,true) returning id`,
			[role, name, `+919${String(userCount++).padStart(9, "0")}`, `${name.replaceAll(" ", "-")}@example.invalid`],
		);
		await pool.query("insert into user_roles(user_id,role_id) select $1,id from roles where name=$2", [user.id, role]);
		await pool.query(
			"insert into addresses(user_id,label,address_line,city,state,pincode,is_default) values($1,'Home','Privacy Test Street','Surat','Gujarat',$2,true)",
			[user.id, pin],
		);
		const token = randomBytes(32).toString("base64url");
		await pool.query("insert into sessions(user_id,token_hash,expires_at) values($1,$2,now()+interval '1 hour')",
			[user.id, createHash("sha256").update(token).digest("hex")]);
		const context = await browser.newContext();
		await context.addCookies([{ name: "technosys_session", value: token, url: origin, httpOnly: true }]);
		const page = await context.newPage();
		page.on("pageerror", (error: Error) => browserErrors.push(`${name}: ${error.message}`));
		page.on("response", (response: { url(): string; status(): number }) => {
			const url = new URL(response.url());
			if (url.origin === origin && response.status() >= 400) {
				failedLocalRequests.add(`${response.status()} ${url.pathname.startsWith("/_serverFn/") ? "/_serverFn/<call>" : url.pathname}`);
			}
		});
		page.setDefaultTimeout(45_000);
		return { id: user.id as string, page, context, token };
	}
	let userCount = 1;
	await pool.query("insert into roles(name) values ('admin'),('customer'),('technician') on conflict do nothing");
	const admin = await seedUser("admin", "Booking Admin");
	const customer = await seedUser("customer", "Private Customer");
	await customer.page.goto(origin);
	await customer.page.getByText("No service categories yet").waitFor();
	const events = await originalFetch(`${origin}/api/events`, { signal: AbortSignal.timeout(8000) });
	assert.equal(events.status, 200);
	assert.ok(events.body);
	let handshake = "";
	for await (const chunk of events.body.pipeThrough(new TextDecoderStream())) {
		handshake += chunk;
		if (handshake.includes("event: sync\ndata: ready\n\n")) break;
	}
	assert.match(handshake, /event: sync\ndata: ready\n\n/);
	const streamKey = `technosys_session=${customer.token}`;
	for (let tries = 0; !browserStreams.has(streamKey) && tries < 40; tries++) await delay(100);
	const disconnect = browserStreams.get(streamKey);
	assert.ok(disconnect, "Expected the customer browser to connect to the event stream");
	const reconnected = customer.page.waitForResponse((response: { url(): string; status(): number }) =>
		response.url() === `${origin}/api/events` && response.status() === 200, { timeout: 10_000 });
	const originalHeading = await customer.page.getByRole("heading", { name: "Popular Categories" }).elementHandle();
	disconnect();
	await admin.page.goto(`${origin}/admin/categories`);
	await admin.page.getByRole("button", { name: "Add Category", exact: true }).click();
	await admin.page.getByRole("dialog").getByLabel("Name").fill("Electrical Test");
	await admin.page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
	await admin.page.getByText("Electrical Test", { exact: true }).waitFor();
	await customer.page.locator("#services").getByRole("link", { name: "Electrical Test" }).waitFor({ timeout: 8000 });
	await reconnected;
	assert.ok(await originalHeading.evaluate((heading: HTMLElement) => heading.isConnected));
	const { rows: [category] } = await pool.query("select id from service_categories where name='Electrical Test'");
	const categorySwitch = admin.page.getByRole("switch", { name: "Electrical Test active" });
	await categorySwitch.click();
	await admin.page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
	await admin.page.getByRole("switch", { name: "Electrical Test active", checked: false }).waitFor();
	await admin.page.locator("li.opacity-65").getByRole("switch", { name: "Electrical Test active" }).waitFor();
	await categorySwitch.click();
	await admin.page.getByRole("dialog").getByRole("button", { name: "Activate" }).click();
	await admin.page.getByRole("switch", { name: "Electrical Test active", checked: true }).waitFor();
	await admin.page.getByRole("link", { name: "Sub Service Categories", exact: true }).click();
	assert.equal(new URL(admin.page.url()).pathname, "/admin/categories");
	await admin.page.getByRole("button", { name: "Add Sub Category", exact: true }).click();
	const editor = admin.page.getByRole("dialog");
	await editor.getByLabel("Main category").selectOption(category.id);
	await editor.getByLabel("Name").fill("Fan Repair Test");
	await editor.getByLabel("Service description").fill("Diagnosis and wiring checks.");
	await editor.getByLabel("Service Charge").fill("125");
	await editor.getByLabel("Technician coin cost").fill("2.50");
	await editor.getByRole("button", { name: "Create" }).click();
	await admin.page.getByText("₹125.00", { exact: true }).waitFor();
	await admin.page.getByText("2.5 coins", { exact: true }).waitFor();
	await admin.page.getByText("Parent: Electrical Test", { exact: true }).waitFor();
	await admin.page.setViewportSize({ width: 390, height: 844 });
	const categoryTabs = admin.page.getByRole("navigation", { name: "Category views" });
	const tabBounds = await categoryTabs.boundingBox();
	assert.ok(tabBounds && Math.abs(tabBounds.x + tabBounds.width / 2 - 195) < 2);
	assert.ok(await admin.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
	await admin.page.setViewportSize({ width: 1280, height: 720 });
	await admin.page.getByText("Filters", { exact: true }).click();
	await admin.page.getByLabel("Main category").selectOption(category.id);
	await admin.page.getByText("Parent: Electrical Test", { exact: true }).waitFor();
	t.diagnostic("Admin created the service and set its charge and coin cost.");
	const { rows: [fan] } = await pool.query("select id from sub_service_categories where name='Fan Repair Test'");

	const date = getAvailabilityClock(new Date(Date.now() + 86_400_000)).today;
	async function seedTechnician(name: string, { pin = "395001", offer = true, hour = 12 } = {}) {
		const account = await seedUser("technician", name, pin);
		const { rows: [profile] } = await pool.query(
			"insert into technician_profiles(user_id,verification_status,active_status) values($1,'approved','active') returning id",
			[account.id],
		);
		await pool.query("insert into technician_service_categories(technician_id,category_id) values($1,$2)", [profile.id, category.id]);
		await pool.query("insert into technician_availability_slots(technician_id,availability_date,start_hour) values($1,$2,$3)", [profile.id, date, hour]);
		await pool.query("insert into technician_wallets(technician_id,balance) values ($1,10)", [profile.id]);
		if (offer) await pool.query("insert into technician_subcategory_services(technician_id,subcategory_id,is_enabled) values($1,$2,true)", [profile.id, fan.id]);
		return { ...account, technicianId: profile.id };
	}
	const first = await seedTechnician("First Technician", { offer: false });
	const second = await seedTechnician("Second Technician");
	const third = await seedTechnician("Third Technician");
	const wrongPin = await seedTechnician("Wrong PIN", { pin: "395002" });
	const wrongService = await seedTechnician("Not Offering Fan Repair", { offer: false });
	const wrongSlot = await seedTechnician("Different Slot", { hour: 13 });
	await admin.page.goto(`${origin}/admin/technicians?status=all`);
	const technicianSearch = admin.page.getByRole("searchbox", { name: "Search name, email or phone" });
	await technicianSearch.fill("First ");
	await admin.page.waitForURL((url: URL) => url.searchParams.get("search") === "First");
	await admin.page.getByText("Second Technician", { exact: true }).waitFor({ state: "hidden" });
	assert.equal(await technicianSearch.inputValue(), "First ");
	assert.ok(await technicianSearch.evaluate((input: HTMLInputElement) => document.activeElement === input));
	await technicianSearch.pressSequentially("Technician");
	await admin.page.waitForURL((url: URL) => url.searchParams.get("search") === "First Technician");
	assert.equal(await technicianSearch.count(), 1);
	assert.equal(await admin.page.getByRole("button", { name: "Apply filters" }).count(), 0);
	await admin.page.getByLabel("Status", { exact: true }).selectOption("rejected");
	await admin.page.getByText("No technician requests found.").waitFor();
	await admin.page.getByLabel("Status", { exact: true }).selectOption("approved");
	await admin.page.getByLabel("Category", { exact: true }).selectOption(category.id);
	await admin.page.waitForURL((url: URL) => url.searchParams.get("category") === category.id);
	await admin.page.getByText("First Technician", { exact: true }).waitFor();
	await first.page.goto(`${origin}/technician/profile`);
	await first.page.getByRole("button", { name: "Enable Fan Repair Test" }).click();
	await first.page.getByRole("button", { name: "Disable Fan Repair Test" }).waitFor();
	await pool.query("update sub_service_categories set name='Updated Fan Repair Test' where id=$1", [fan.id]);
	await first.page.getByRole("button", { name: "Disable Updated Fan Repair Test" }).waitFor({ timeout: 8000 });
	await pool.query("update sub_service_categories set name='Fan Repair Test' where id=$1", [fan.id]);
	assert.equal(await first.page.getByLabel("Service price (₹)").count(), 0);
	t.diagnostic("Technician enabled the service without setting a price.");

	// The third technician must still see a fresh offer when EventSource is unavailable.
	await third.page.route("**/api/events", (route: { abort: () => Promise<void> }) => route.abort());
	await Promise.all([first, second, third, wrongPin, wrongService, wrongSlot].map(
		({ page }) => page.goto(`${origin}/technician/dashboard`),
	));
	const blockEvents = (route: { abort: () => Promise<void> }) => route.abort();
	await customer.page.route("**/api/events", blockEvents);
	await customer.page.goto(origin);
	const startedBrowse = performance.now();
	await customer.page.locator("#services").getByRole("link", { name: "Electrical Test" }).click();
	await customer.page.locator("#services").getByRole("link", { name: /Fan Repair Test/ }).waitFor();
	recordTiming("Choose category → subservices visible", startedBrowse);
	const startedDetails = performance.now();
	await customer.page.locator("#services").getByRole("link", { name: /Fan Repair Test/ }).click();
	await customer.page.getByRole("button", { name: "Book Service" }).waitFor();
	recordTiming("Choose subservice → Book Service available", startedDetails);
	const startedModal = performance.now();
	await customer.page.getByRole("button", { name: "Book Service" }).click();
	const booking = customer.page.getByRole("dialog", { name: "Book Service" });
	await booking.getByLabel("Select date (IST)").waitFor();
	recordTiming("Book Service → coverage ready", startedModal);
	assert.match(await booking.getByLabel("Service address").locator("option:checked").innerText(), /Privacy Test Street, Surat, Gujarat, 395001/);
	const startedSlots = performance.now();
	await booking.getByLabel("Select date (IST)").fill(date);
	const slot = booking.getByLabel("Time slot (IST)");
	await slot.selectOption("12");
	recordTiming("Select date → time slot can be selected", startedSlots);
	await slot.focus();
	const originalSlot = await slot.elementHandle();
	const dialogScroll = await slot.evaluate((select: HTMLElement) => select.closest("dialog")?.scrollTop);
	let documentRequests = 0;
	const countDocuments = (request: { resourceType(): string }) => {
		if (request.resourceType() === "document") documentRequests++;
	};
	customer.page.on("request", countDocuments);
	await pool.query("update sub_service_categories set service_charge_paise=12600 where id=$1", [fan.id]);
	await booking.getByText("₹126.00", { exact: true }).waitFor({ timeout: 8000 });
	assert.ok(await originalSlot.evaluate((select: HTMLElement) => select.isConnected && select === document.activeElement));
	assert.equal(await slot.inputValue(), "12");
	assert.equal(await slot.evaluate((select: HTMLElement) => select.closest("dialog")?.scrollTop), dialogScroll);
	await pool.query("update sub_service_categories set service_charge_paise=12500 where id=$1", [fan.id]);
	await booking.getByText("₹125.00", { exact: true }).waitFor({ timeout: 8000 });
	assert.equal(await slot.inputValue(), "12");
	assert.equal(documentRequests, 0);
	customer.page.off("request", countDocuments);
	await customer.page.unroute("**/api/events", blockEvents);
	const startedRequest = performance.now();
	const liveOffer = first.page.getByRole("button", { name: "Accept", exact: true }).waitFor({ timeout: 8000 })
		.then(() => recordTiming("Send Request → live technician offer", startedRequest));
	const fallbackOffer = third.page.getByRole("button", { name: "Accept", exact: true }).waitFor({ timeout: 8000 })
		.then(() => recordTiming("Send Request → technician offer with stream blocked", startedRequest));
	await booking.getByRole("button", { name: "Send Request" }).click();
	await customer.page.getByText("Finding a technician…", { exact: true }).waitFor();
	await customer.page.getByText(/Service address: Privacy Test Street, Surat, Gujarat, 395001/).waitFor();
	recordTiming("Send Request → customer booking visible", startedRequest);
	await Promise.all([liveOffer, fallbackOffer]);
	const fallbackCustomer = await customer.context.newPage();
	await fallbackCustomer.route("**/api/events", (route: { abort: () => Promise<void> }) => route.abort());
	await fallbackCustomer.goto(`${origin}/customer/bookings`);
	await fallbackCustomer.getByText("Finding a technician…", { exact: true }).waitFor({ timeout: 8000 });
	assert.equal(await customer.page.getByRole("button", { name: "Make Payment" }).count(), 0);
	assert.equal(await customer.page.getByRole("button", { name: "Chat" }).count(), 0);
	const { rows: [request] } = await pool.query("select id,service_charge_paise from customer_booking_requests");
	assert.equal(request.service_charge_paise, 12500);
	const { rows: offers } = await pool.query("select technician_id from technician_booking_offers where request_id=$1", [request.id]);
	assert.deepEqual(offers.map(({ technician_id }) => technician_id).sort(), [first.technicianId, second.technicianId, third.technicianId].sort());
	await Promise.all([first, second, third].map(({ page }) => page.getByRole("button", { name: "Accept", exact: true }).waitFor({ timeout: 8000 })));
	for (const { page } of [wrongPin, wrongService, wrongSlot]) {
		await page.getByText("No incoming requests", { exact: true }).waitFor();
		assert.equal(await page.getByRole("button", { name: "Accept", exact: true }).count(), 0);
	}
	assert.equal(await first.page.getByText("Privacy Test Street").count(), 0);
	assert.equal(await first.page.getByText("Private Customer").count(), 0);
	t.diagnostic("The three eligible dashboards received the offer; all excluded dashboards stayed empty.");

	// Queue the first browser action, then a competing action on another connection.
	const gate = await pool.connect();
	try {
		await gate.query("begin");
		await gate.query("select id from customer_booking_requests where id=$1 for update", [request.id]);
		async function waitForBlockedAccepts(count: number) {
			for (let attempt = 0; attempt < 60; attempt++) {
				const { rows: [result] } = await pool.query(
					`select count(*)::int n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'
						and query ilike '%for update of "customer_booking_requests"%'`,
				);
				if (result.n >= count) return;
				await delay(100);
			}
			assert.fail(`Expected ${count} booking acceptance transactions to wait on the request lock`);
		}
		await first.page.getByRole("button", { name: "Accept", exact: true }).click();
		await waitForBlockedAccepts(1);
		await second.page.getByRole("button", { name: "Accept", exact: true }).click();
		await waitForBlockedAccepts(2);
		const startedAccepted = performance.now();
		const acceptanceUpdates = [
			first.page.getByText("Waiting for payment", { exact: true }).waitFor()
				.then(() => recordTiming("Acceptance commit → technician waiting for payment", startedAccepted)),
			customer.page.getByRole("button", { name: "Make Payment" }).waitFor({ timeout: 8000 })
				.then(() => recordTiming("Acceptance commit → customer sees Make Payment", startedAccepted)),
			fallbackCustomer.getByRole("button", { name: "Make Payment" }).waitFor({ timeout: 8000 })
				.then(() => recordTiming("Acceptance commit → customer sees Make Payment with stream blocked", startedAccepted)),
		];
		await gate.query("commit");
		await Promise.all(acceptanceUpdates);
	} finally {
		await gate.query("rollback");
		gate.release();
	}
	await second.page.getByText("This request is no longer open.", { exact: true }).waitFor();
	await third.page.getByText("No incoming requests", { exact: true }).waitFor();
	const { rows: held } = await pool.query("select technician_id,coins from booking_reservations where request_id=$1", [request.id]);
	assert.deepEqual(held, [{ technician_id: first.technicianId, coins: "2.50" }]);
	assert.equal(await first.page.getByText("Privacy Test Street").count(), 0);
	assert.equal(await customer.page.getByText("First Technician").count(), 0);
	assert.equal(await customer.page.getByRole("link", { name: "Call", exact: true }).count(), 0);
	await first.page.getByRole("link", { name: "View bookings" }).click();
	await first.page.getByText("No active bookings yet.", { exact: true }).waitFor();
	t.diagnostic("Two PostgreSQL transactions contended for the same request; the first technician won.");

	await customer.context.route("https://checkout.razorpay.com/v1/checkout.js", (route: any) => route.fulfill({
		contentType: "application/javascript",
		body: "window.Razorpay = class { constructor(options) { this.options = options; } open() { window.__bookingCheckout = this.options; } };",
	}));
	await fallbackCustomer.close();
	const startedCheckout = performance.now();
	await customer.page.getByRole("button", { name: "Make Payment" }).click();
	await customer.page.waitForFunction("Boolean(window.__bookingCheckout)");
	recordTiming("Make Payment → mocked checkout ready", startedCheckout);
	assert.ok(order);
	assert.equal(order.amount, 12500);
	const signature = createHmac("sha256", razorpaySecret).update(`${order.id}|pay_Browser`).digest("hex");
	const startedCapture = performance.now();
	await customer.page.evaluate(`window.__bookingCheckout.handler(${JSON.stringify({
		razorpay_order_id: order.id, razorpay_payment_id: "pay_Browser", razorpay_signature: signature,
	})})`);
	await customer.page.getByText("Payment verified — booking confirmed.", { exact: true }).waitFor();
	recordTiming("Mocked capture callback → customer confirmation", startedCapture);
	const payload = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_Browser", order_id: order.id } } } });
	const webhook = await fetch(`${origin}/api/razorpay/booking-webhook`, {
		method: "POST", body: payload,
		headers: { "X-Razorpay-Signature": createHmac("sha256", webhookSecret).update(payload).digest("hex") },
	});
	assert.equal(webhook.status, 204);
	assert.equal(orderPosts, 1);
	const { rows: wallets } = await pool.query("select technician_id,balance from technician_wallets");
	assert.equal(wallets.find(({ technician_id }) => technician_id === first.technicianId)?.balance, "7.50");
	assert.ok(wallets.filter(({ technician_id }) => technician_id !== first.technicianId).every(({ balance }) => balance === "10.00"));

	await customer.page.getByText(/Technician: First Technician/).waitFor();
	await customer.page.getByRole("link", { name: "Call", exact: true }).waitFor();
	await first.page.getByText(/Customer: Private Customer/).waitFor();
	await first.page.getByText(/Privacy Test Street/).waitFor();
	await first.page.getByRole("link", { name: "Call", exact: true }).waitFor();
	await first.page.getByText("2.5 coins used", { exact: true }).waitFor();
	await first.page.setViewportSize({ width: 390, height: 844 });
	await first.page.getByRole("button", { name: "I Have Arrived", exact: true }).waitFor();
	assert.ok(await first.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
	await first.page.setViewportSize({ width: 1280, height: 720 });
	await second.page.goto(`${origin}/technician/bookings`);
	await second.page.getByText("No active bookings yet.", { exact: true }).waitFor();
	assert.equal(await second.page.getByText(/Privacy Test Street/).count(), 0);
	assert.equal(await second.page.getByRole("button", { name: "Chat" }).count(), 0);

	const startedChat = performance.now();
	await customer.page.getByRole("button", { name: "Chat", exact: true }).click();
	const customerChat = customer.page.getByRole("dialog", { name: "Chat with First Technician" });
	await customerChat.getByLabel("Message", { exact: true }).fill("I will be home for the visit.");
	recordTiming("Open chat → message field usable", startedChat);
	await customerChat.getByRole("button", { name: "Send message" }).click();
	await customerChat.getByText("I will be home for the visit.", { exact: true }).waitFor();
	await first.page.bringToFront();
	await first.page.locator('[aria-label="1 unread messages"]').waitFor();
	await first.page.getByRole("button", { name: /^Chat/ }).click();
	const technicianChat = first.page.getByRole("dialog", { name: "Chat with Private Customer" });
	await technicianChat.getByText("I will be home for the visit.", { exact: true }).waitFor();
	await technicianChat.getByLabel("Message", { exact: true }).fill("Thank you. I will see you then.");
	await technicianChat.getByRole("button", { name: "Send message" }).click();
	await customer.page.bringToFront();
	await customerChat.getByText("Thank you. I will see you then.", { exact: true }).waitFor();
	await customerChat.getByRole("button", { name: "Close modal" }).click();
	await technicianChat.getByRole("button", { name: "Close modal" }).click();

	await pool.query("insert into technician_availability_slots(technician_id,availability_date,start_hour) values ($1,$2,16)", [first.technicianId, date]);
	await customer.page.getByRole("button", { name: "Reschedule", exact: true }).click();
	const reschedule = customer.page.getByRole("dialog", { name: "Reschedule booking" });
	await reschedule.getByLabel("New time slot (IST)").selectOption("16");
	const startedMove = performance.now();
	await reschedule.getByRole("button", { name: "Confirm new time" }).click();
	await customer.page.getByText(/4:00 PM – 5:00 PM IST/).waitFor();
	await first.page.getByText(/4:00 PM – 5:00 PM IST/).waitFor();
	recordTiming("Confirm new time → updated in both accounts", startedMove);
	assert.equal(orderPosts, 1);

	const availability = await first.context.newPage();
	const availabilityConnected = availability.waitForResponse(
		(response: { url(): string; status(): number }) => response.url() === `${origin}/api/events` && response.status() === 200,
	);
	await availability.goto(`${origin}/technician/availability`);
	await availabilityConnected;
	await availability.getByLabel("Select date").fill(date);
	const availabilitySlots = availability.getByRole("list", { name: "One-hour slots" });
	const bookedSlot = availabilitySlots.getByRole("button", { name: /16:00 – 17:00/ });
	await bookedSlot.getByText("Reserved", { exact: true }).waitFor();

	await first.page.getByRole("button", { name: "I Have Arrived", exact: true }).click();
	const earlyArrival = first.page.getByRole("dialog", { name: "Verify arrival" });
	await earlyArrival.getByRole("button", { name: "Send code by email" }).click();
	await first.page.getByText("Verification opens 30 minutes before the scheduled start time (IST).", { exact: true }).waitFor();
	assert.equal(bookingEmails.length, 0);
	await earlyArrival.getByRole("button", { name: "Close modal" }).click();

	// Move the disposable appointment into the allowed period to finish the browser journey.
	const yesterday = getAvailabilityClock(new Date(Date.now() - 86_400_000)).today;
	await pool.query("update booking_reservations set slot_date=$1 where request_id=$2", [yesterday, request.id]);
	await pool.query("update customer_booking_requests set slot_date=$1 where id=$2", [yesterday, request.id]);
	await pool.query("insert into technician_availability_slots(technician_id,availability_date,start_hour) values ($1,$2,8)", [first.technicianId, yesterday]);
	await availability.getByLabel("Select date").fill(yesterday);
	await bookedSlot.getByText("Elapsed · Reserved", { exact: true }).waitFor();

	async function verifyEmailedCode(stage: "arrival" | "completion", index: number) {
		await first.page.getByRole("button", { name: stage === "arrival" ? "I Have Arrived" : "Verify completion", exact: true }).click();
		const modal = first.page.getByRole("dialog", { name: `Verify ${stage}` });
		const startedSend = performance.now();
		await modal.getByRole("button", { name: "Send code by email" }).click();
		await modal.getByRole("button", { name: /^Send again in/ }).waitFor();
		recordTiming(`Send ${stage} code → mocked email accepted`, startedSend);
		const email = bookingEmails[index];
		assert.equal(email?.to, "Private-Customer@example.invalid");
		assert.match(email.subject, new RegExp(stage));
		const code = /\bcode is ([0-9]{6})\b/.exec(email.text)?.[1];
		assert.ok(code);
		assert.equal(await modal.getByText(code, { exact: true }).count(), 0);
		await modal.getByLabel("6-digit code").fill(code);
		const startedVerify = performance.now();
		await modal.getByRole("button", { name: "Verify code" }).click();
		await modal.waitFor({ state: "hidden" });
		recordTiming(`Verify ${stage} code → dialog closed`, startedVerify);
	}
	await verifyEmailedCode("arrival", 0);
	await customer.page.getByText("Arrival verified — service in progress.", { exact: true }).waitFor();
	assert.equal(await customer.page.getByRole("button", { name: "Reschedule", exact: true }).count(), 0);
	await verifyEmailedCode("completion", 1);
	await availability.bringToFront();
	await bookedSlot.getByText("Work done", { exact: true }).waitFor();
	assert.match(await bookedSlot.getAttribute("class") ?? "", /\bbg-slate-700\b/);
	const elapsedSlot = availabilitySlots.getByRole("button", { name: /08:00 – 09:00/ });
	await elapsedSlot.getByText("Elapsed", { exact: true }).waitFor();
	assert.equal(await elapsedSlot.getAttribute("aria-pressed"), "true");
	assert.match(await elapsedSlot.getAttribute("class") ?? "", /\bbg-slate-100\b/);
	assert.ok(await elapsedSlot.isDisabled());
	await availability.close();
	for (let attempt = 0; bookingEmails.length < 3 && attempt < 40; attempt++) await delay(100);
	const invoiceEmail = bookingEmails[2];
	assert.equal(invoiceEmail?.to, "Private-Customer@example.invalid");
	assert.match(invoiceEmail.subject, /^Technosys invoice TS-\d{4}-\d+$/);
	assert.equal(invoiceEmail.attachments?.length, 1);
	assert.equal(invoiceEmail.attachments?.[0].contentType, "application/pdf");
	assert.match(invoiceEmail.attachments?.[0].filename ?? "", /^TS-\d{4}-\d+\.pdf$/);
	assert.ok(invoiceEmail.attachments?.[0].content.subarray(0, 5).equals(Buffer.from("%PDF-")));
	await first.page.getByRole("link", { name: "Completed Bookings" }).click();
	await first.page.getByText("Completed", { exact: true }).waitFor();
	assert.equal(await first.page.getByRole("button", { name: /^Chat/ }).count(), 0);
	assert.equal(await first.page.getByRole("link", { name: "Call", exact: true }).count(), 0);
	await customer.page.getByRole("button", { name: "History (1)" }).click();
	await customer.page.getByText("Completed.", { exact: true }).waitFor();
	const { rows: [invoice] } = await pool.query("select amount_paise, provider_payment_id from booking_invoices");
	assert.deepEqual(invoice, { amount_paise: 12500, provider_payment_id: "pay_Browser" });
	assert.equal(bookingEmails.filter(({ subject }) => subject.startsWith("Technosys invoice")).length, 1);
	assert.equal(await customer.page.getByRole("button", { name: /^Chat/ }).count(), 0);
	assert.equal(await customer.page.getByRole("link", { name: "Call", exact: true }).count(), 0);
	const feedback = await first.context.newPage();
	await feedback.goto(`${origin}/technician/feedback`);
	await feedback.getByText(/No feedback yet/).waitFor();
	await customer.page.getByRole("button", { name: "Rate booking" }).click();
	const review = customer.page.getByRole("dialog", { name: "Rate this booking" });
	await review.getByRole("radio", { name: "5 stars", exact: true }).check();
	await review.getByLabel("Comment (optional)").fill("Efficient service.");
	const startedReview = performance.now();
	await review.getByRole("button", { name: "Submit review" }).click();
	await customer.page.getByRole("img", { name: "Your rating: 5 out of 5 stars" }).waitFor();
	recordTiming("Submit review → rating shown in history", startedReview);
	await feedback.getByRole("list", { name: "Customer feedback" }).getByText("Efficient service.", { exact: true }).waitFor();
	await feedback.getByText(/Customer: Private Customer/).waitFor();
	await feedback.getByText(/Service: Fan Repair Test/).waitFor();
	await feedback.getByText("5.0", { exact: true }).waitFor();
	await admin.page.goto(`${origin}/admin/feedback`);
	await admin.page.getByText("Efficient service.", { exact: true }).waitFor();
	await admin.page.getByRole("link", { name: "Complaints" }).click();
	await admin.page.getByText("No service complaints have been submitted.").waitFor();
	await customer.page.getByRole("button", { name: "Report an issue" }).click();
	const complaint = customer.page.getByRole("dialog", { name: "Report a service issue" });
	await complaint.getByLabel("What went wrong?").fill("Private booking complaint.");
	await complaint.getByRole("button", { name: "Submit complaint" }).click();
	await customer.page.getByText("Complaint submitted", { exact: true }).waitFor();
	await admin.page.getByText("Private booking complaint.", { exact: true }).waitFor();
	await admin.page.getByText(/Technician: First Technician/).waitFor();
	assert.equal(await feedback.getByText("Private booking complaint.", { exact: true }).count(), 0);
	const privateAdminPage = await customer.context.newPage();
	await privateAdminPage.goto(`${origin}/admin/feedback?tab=complaints`);
	await privateAdminPage.getByRole("alert").filter({ hasText: "You do not have permission to view feedback." }).waitFor();
	await privateAdminPage.close();
	await second.page.goto(`${origin}/technician/feedback`);
	await second.page.getByText(/No feedback yet/).waitFor();
	await feedback.close();
	await customer.page.goto(`${origin}/?category=${category.id}&service=${fan.id}#services`);
	await customer.page.getByText("Efficient service.", { exact: true }).waitFor();
	t.diagnostic("Call and Chat disappeared after completion. A star rating appeared both publicly and in the assigned technician’s private Feedback page.");

	const buyer = await seedTechnician("Coin Buyer", { offer: false });
	await pool.query("update technician_wallets set balance=0 where technician_id=$1", [buyer.technicianId]);
	await pool.query("insert into subscription_packages(name, description, price_paise, coins) values ('Classic', 'Starter package', 19900, 15)");
	await pool.query("insert into subscription_packages(name, description, price_paise, coins, is_active) values ('Retired Plan', 'Previously offered', 9900, 5, false)");
	await admin.page.goto(`${origin}/admin/subscriptions`);
	await admin.page.locator("article.opacity-65").getByText("Retired Plan", { exact: true }).waitFor();
	await admin.page.goto(`${origin}/admin/dashboard`);
	const adminTotals = admin.page.getByRole("region", { name: "Dashboard totals" });
	await adminTotals.getByText("₹125.00", { exact: true }).waitFor();
	assert.equal(await admin.page.getByRole("heading", { name: "Payment reviews" }).count(), 0);
	assert.equal(await admin.page.getByRole("heading", { name: "Technician applications", exact: true }).count(), 0);
	await admin.page.getByRole("heading", { name: "Pending approvals" }).waitFor();
	await buyer.context.route("https://checkout.razorpay.com/v1/checkout.js", (route: any) => route.fulfill({
		contentType: "application/javascript",
		body: "window.Razorpay = class { constructor(options) { this.options = options; } open() { window.__walletCheckout = this.options; } };",
	}));
	await buyer.page.goto(`${origin}/technician/subscription`);
	await buyer.page.getByText("0.00 coins", { exact: true }).waitFor();
	await buyer.page.getByRole("button", { name: "Buy now" }).click();
	await buyer.page.waitForFunction("window.__walletCheckout?.order_id === 'order_Wallet1'");
	assert.equal(walletOrders.get("order_Wallet1")?.amount, 19900);
	const walletProof = {
		razorpay_order_id: "order_Wallet1",
		razorpay_payment_id: "pay_Wallet1",
		razorpay_signature: createHmac("sha256", razorpaySecret).update("order_Wallet1|pay_Wallet1").digest("hex"),
	};
	await buyer.page.evaluate(`window.__walletCheckout.handler(${JSON.stringify(walletProof)})`);
	await buyer.page.getByText("15.00 coins", { exact: true }).first().waitFor();
	await buyer.page.getByText("Successful", { exact: true }).waitFor();
	await buyer.page.getByRole("button", { name: "Buy now" }).click();
	await buyer.page.waitForFunction("window.__walletCheckout?.order_id === 'order_Wallet2'");
	await buyer.page.evaluate("window.__walletCheckout.modal.ondismiss()");
	const check = buyer.page.getByRole("button", { name: "Check payment for Classic" });
	await check.click();
	await buyer.page.getByText("Razorpay hasn’t confirmed a captured payment for this purchase yet.", { exact: true }).waitFor();
	capturedWalletOrders.add("order_Wallet2");
	await check.click();
	await buyer.page.getByText("30.00 coins", { exact: true }).waitFor();
	await adminTotals.getByText("₹523.00", { exact: true }).waitFor({ timeout: 8000 });
	const { rows: [buyerWallet] } = await pool.query("select balance from technician_wallets where technician_id=$1", [buyer.technicianId]);
	assert.equal(buyerWallet.balance, "30.00");
	t.diagnostic("A zero-coin technician bought a package with Test Mode keys alone and recovered a second payment whose checkout callback was missed.");

	await Promise.all([
		first.page.goto(`${origin}/technician/analytics`),
		second.page.goto(`${origin}/technician/analytics`),
	]);
	await first.page.getByRole("heading", { name: "My Analytics Dashboard" }).waitFor();
	await first.page.getByText("₹125.00", { exact: true }).first().waitFor();
	await first.page.getByRole("region", { name: "Today's live activity" }).getByText("₹125.00", { exact: true }).waitFor();
	await admin.page.getByRole("region", { name: "Today's live activity" }).getByText("₹523.00", { exact: true }).waitFor();
	await second.page.getByRole("heading", { name: "My Analytics Dashboard" }).waitFor();
	await second.page.getByRole("region", { name: "Service Charges by category" }).waitFor();
	assert.equal(await second.page.getByText("₹125.00", { exact: true }).count(), 0);
	const customerAnalytics = await customer.context.newPage();
	await customerAnalytics.goto(`${origin}/technician/analytics`);
	await customerAnalytics.getByRole("alert").filter({ hasText: "Analytics is only available to approved, active technicians." }).waitFor();
	await customerAnalytics.goto(`${origin}/admin/dashboard`);
	await customerAnalytics.getByRole("alert").filter({ hasText: "You do not have permission to view this page." }).waitFor();
	await customerAnalytics.close();

	for (const page of [first.page, admin.page]) {
		await page.bringToFront();
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await page.setViewportSize({ width: 390, height: 680 });
		await page.evaluate(() => window.scrollTo(0, 0));
		await Promise.all([
			page.waitForResponse((response: { url(): string; status(): number }) =>
				response.url() === `${origin}/api/events` && response.status() === 200),
			page.reload(),
		]);
		const range = page.getByLabel("Analytics date range");
		const refresh = page.getByRole("button", { name: "Refresh Data", exact: true });
		await Promise.all([
			page.waitForURL((url: URL) => ["7", '"7"'].includes(url.searchParams.get("preset") ?? "")),
			range.selectOption("7"),
		]);
		const chart = page.getByRole("region", { name: "Service Charges by category", exact: true });
		const values = chart.getByText("View chart values", { exact: true });
		await values.waitFor();
		assert.equal(await chart.locator("svg.recharts-surface").count(), 0, "Offscreen charts wait before drawing");
		async function watchBarGrowth() {
			await chart.evaluate((element: HTMLElement) => {
				element.dataset.entranceFrames = "0";
				const observer = new MutationObserver((mutations) => {
					const frames = mutations.filter(({ target }) => (target as Element).matches("path.recharts-rectangle")).length;
					if (!frames) return;
					const total = Number(element.dataset.entranceFrames) + frames;
					element.dataset.entranceFrames = String(total);
					if (total >= 3) observer.disconnect();
				});
				observer.observe(element, { attributes: true, subtree: true, attributeFilter: ["d"] });
			});
		}
		const waitForBarGrowth = () => page.waitForFunction(() => Number(document.querySelector<HTMLElement>(
			'[aria-label="Service Charges by category"]',
		)?.dataset.entranceFrames) >= 3);
		await watchBarGrowth();
		await chart.scrollIntoViewIfNeeded();
		await waitForBarGrowth();
		await values.click();
		await chart.getByRole("table").waitFor();
		const chartElement = await chart.elementHandle();
		await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight);
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		const scroll = await page.evaluate(() => window.scrollY);
		const bounds = await refresh.boundingBox();
		assert.ok(scroll > 0 && bounds && bounds.y >= 62 && bounds.y < 180, "Analytics refresh stays below the header at the bottom of the page");
		await refresh.click();
		await page.getByText("Analytics updated just now.", { exact: true }).waitFor();
		assert.ok(await chartElement?.evaluate((element: HTMLElement) => element.isConnected), "Refresh keeps the chart card mounted");
		assert.equal(await chart.evaluate((element: HTMLElement) => element.getAnimations().length), 0, "Refresh does not animate the card border");
		assert.ok(await chart.getByRole("table").isVisible(), "Refresh keeps expanded chart values open");
		await page.waitForFunction(() => !Array.from(document.querySelectorAll("button")).some(
			(button) => button.textContent?.trim() === "Refresh Data" && button.getAttribute("aria-busy") === "true",
		));
		assert.equal(await range.inputValue(), "7");
		assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - scroll) <= 2, "Refresh preserves analytics scroll position");
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
		await watchBarGrowth();
		await chart.scrollIntoViewIfNeeded();
		await waitForBarGrowth();
		await page.setViewportSize({ width: 1280, height: 720 });
	}
	t.diagnostic("Both analytics dashboards showed verified figures. Technician figures were isolated and Refresh stayed usable while scrolled on mobile.");

	if (audit) {
		async function measurePage(label: string, page: typeof customer.page, path: string, ready: () => Promise<void>) {
			const times: number[] = [];
			const ttfb: number[] = [];
			for (let sample = 0; sample < 3; sample++) {
				const started = performance.now();
				const response = sample === 0
					? await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" })
					: await page.reload({ waitUntil: "domcontentloaded" });
				assert.equal(response?.status(), 200);
				await ready();
				times.push(Math.round(performance.now() - started));
				ttfb.push(await page.evaluate(() => Math.round((performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).responseStart)));
			}
			t.diagnostic(`PAGE ${label}: ready median=${median(times)} ms (${times.join(", ")}); TTFB median=${median(ttfb)} ms`);
			const visibleText = await page.locator("body").innerText();
			const uuid = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i;
			assert.doesNotMatch(visibleText, uuid, `${label} displayed a database UUID`);
		}
		await pool.query(`insert into technician_control_events(technician_id,grant_id,actor_id,action,reason)
			select technician_id,id,$2,'enable_service','Audit fixture' from technician_service_categories where technician_id=$1 and category_id=$3`,
		[first.technicianId, admin.id, category.id]);
		await measurePage("Customer home/catalog", customer.page, "/", () => customer.page.getByRole("link", { name: "Electrical Test" }).waitFor());
		await measurePage("Customer service/details and review", customer.page, `/?category=${category.id}&service=${fan.id}#services`,
			() => customer.page.getByText("Efficient service.", { exact: true }).waitFor());
		await measurePage("Customer My Bookings/history", customer.page, "/customer/bookings", () => customer.page.getByRole("img", { name: "Your rating: 5 out of 5 stars" }).waitFor());
		await measurePage("Technician Incoming Requests", first.page, "/technician/dashboard", () => first.page.getByText("No incoming requests", { exact: true }).waitFor());
		await measurePage("Technician Active Bookings", first.page, "/technician/bookings", () => first.page.getByText("No active bookings yet.", { exact: true }).waitFor());
		await measurePage("Technician Completed Bookings", first.page, "/technician/bookings?view=completed", () => first.page.getByText(/Customer: Private Customer/).waitFor());
		await measurePage("Technician availability", first.page, "/technician/availability", () => first.page.getByRole("list", { name: "One-hour slots" }).waitFor());
		await measurePage("Technician service profile", first.page, "/technician/profile", () => first.page.getByRole("button", { name: "Disable Fan Repair Test" }).waitFor());
		await measurePage("Admin main categories", admin.page, "/admin/categories", () => admin.page.getByText("Electrical Test", { exact: true }).first().waitFor());
		await measurePage("Admin subcategories", admin.page, `/admin/categories/subcategories?parent=${category.id}`, () => admin.page.getByText("₹125.00", { exact: true }).waitFor());
		await measurePage("Admin technician details", admin.page, `/admin/technicians/${first.technicianId}`, () => admin.page.getByText(/Audit fixture/).waitFor());
		await admin.page.getByText(/By Booking Admin · Electrical Test · Audit fixture/).waitFor();
		await customer.page.setViewportSize({ width: 390, height: 844 });
		await customer.page.goto(`${origin}/?category=${category.id}&service=${fan.id}`);
		await customer.page.getByRole("button", { name: "Book Service" }).click();
		await customer.page.getByRole("dialog", { name: "Book Service" }).getByLabel("Service address").waitFor();
		assert.ok(await customer.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
			"Booking dialog page should not scroll horizontally on mobile");
		t.diagnostic(`Local HTTP issues: ${[...failedLocalRequests].join(", ") || "none"}`);
	}
	await admin.page.goto(`${origin}/admin/categories`);
	const categoryPagination = admin.page.getByRole("navigation", { name: "Pagination" });
	await categoryPagination.getByText("Page 1 of 1", { exact: true }).waitFor();
	assert.ok(await categoryPagination.getByRole("button", { name: "Next" }).isDisabled());
	await admin.page.getByRole("link", { name: "Sub Service Categories", exact: true }).click();
	await categoryPagination.getByText("Page 1 of 1", { exact: true }).waitFor();
	assert.ok(await categoryPagination.getByRole("button", { name: "Next" }).isDisabled());

	await pool.query(`insert into service_categories(name, is_active)
		select 'Pagination Category ' || lpad(index::text, 2, '0'), false from generate_series(1, 21) as index`);
	await pool.query(`insert into sub_service_categories(category_id, name, description, coins_required, is_active)
		select $1, 'Pagination Service ' || lpad(index::text, 2, '0'), 'Pagination fixture', 1, false from generate_series(1, 21) as index`, [category.id]);
	for (const path of ["/admin/categories?status=inactive", "/admin/categories?tab=sub&status=inactive"]) {
		await admin.page.goto(`${origin}${path}`);
		await categoryPagination.getByText("1–20 of 21", { exact: true }).waitFor();
		await categoryPagination.getByRole("button", { name: "Next" }).click();
		await categoryPagination.getByText("21–21 of 21", { exact: true }).waitFor();
		assert.equal(new URL(admin.page.url()).searchParams.get("status"), "inactive");
		await categoryPagination.getByRole("button", { name: "Previous" }).click();
		await categoryPagination.getByText("1–20 of 21", { exact: true }).waitFor();
	}
	assert.deepEqual(browserErrors, []);
});

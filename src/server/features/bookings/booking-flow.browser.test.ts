import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { getAvailabilityClock } from "#/features/technician/availabilitySchedule";

const databaseUrl = process.env.TECHNOSYS_BOOKING_BROWSER_DB;
const browserModule = process.env.TECHNOSYS_BOOKING_PLAYWRIGHT;
const chrome = process.env.TECHNOSYS_TEST_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const builtServer = resolve("dist/server/server.js");

test("four-module browser journey broadcasts to every matching technician, assigns the first response, and debits only that technician", {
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
		JWT_SECRET: "booking-browser-fixture-not-a-real-secret",
		OTP_SECRET: "booking-browser-fixture-not-a-real-otp-key",
		RAZORPAY_KEY_ID: "rzp_test_BrowserFixture",
		RAZORPAY_KEY_SECRET: razorpaySecret,
		RAZORPAY_WEBHOOK_SECRET: "",
		RAZORPAY_BOOKING_WEBHOOK_SECRET: webhookSecret,
		RAZORPAY_BOOKING_CHECKOUT_ENABLED: "1",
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

	const { default: app } = await import(pathToFileURL(builtServer).href);
	const server = createServer(async (incoming, outgoing) => {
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
			}));
			outgoing.writeHead(response.status, Object.fromEntries(response.headers));
			outgoing.end(Buffer.from(await response.arrayBuffer()));
		} catch (error) {
			console.error(error);
			outgoing.writeHead(500).end();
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
		page.on("pageerror", (error: Error) => t.diagnostic(`${name}: ${error.message}`));
		page.setDefaultTimeout(45_000);
		return { id: user.id as string, page, context };
	}
	let userCount = 1;
	await pool.query("insert into roles(name) values ('admin'),('customer'),('technician') on conflict do nothing");
	const admin = await seedUser("admin", "Booking Admin");
	const customer = await seedUser("customer", "Private Customer");
	await admin.page.goto(`${origin}/admin/categories`);
	await admin.page.getByRole("button", { name: "Add main category" }).click();
	await admin.page.getByRole("dialog").getByLabel("Name").fill("Electrical Test");
	await admin.page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
	await admin.page.getByText("Electrical Test", { exact: true }).waitFor();
	const { rows: [category] } = await pool.query("select id from service_categories where name='Electrical Test'");
	await admin.page.goto(`${origin}/admin/categories/subcategories?parent=${category.id}`);
	await admin.page.getByRole("button", { name: "Add subcategory" }).click();
	const editor = admin.page.getByRole("dialog");
	await editor.getByLabel("Main category").selectOption(category.id);
	await editor.getByLabel("Name").fill("Fan Repair Test");
	await editor.getByLabel("Service description").fill("Diagnosis and wiring checks.");
	await editor.getByLabel("Service Charge").fill("125");
	await editor.getByLabel("Technician coin cost").fill("2.50");
	await editor.getByRole("button", { name: "Create" }).click();
	await admin.page.getByText("₹125.00", { exact: true }).waitFor();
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
	await first.page.goto(`${origin}/technician/profile`);
	await first.page.getByRole("button", { name: "Enable Fan Repair Test" }).click();
	await first.page.getByRole("button", { name: "Disable Fan Repair Test" }).waitFor();
	assert.equal(await first.page.getByLabel("Service price (₹)").count(), 0);
	t.diagnostic("Technician enabled the service without setting a price.");

	await Promise.all([first, second, third, wrongPin, wrongService, wrongSlot].map(
		({ page }) => page.goto(`${origin}/technician/dashboard`),
	));
	await customer.page.goto(origin);
	await customer.page.locator("#services").getByRole("link", { name: "Electrical Test" }).click();
	await customer.page.locator("#services").getByRole("link", { name: /Fan Repair Test/ }).click();
	await customer.page.getByRole("button", { name: "Book Service" }).click();
	const booking = customer.page.getByRole("dialog", { name: "Book Service" });
	await booking.getByLabel("Select date (IST)").fill(date);
	await booking.getByLabel("Time slot (IST)").selectOption("12");
	await booking.getByRole("button", { name: "Send Request" }).click();
	await customer.page.getByText("Finding a technician…", { exact: true }).waitFor();
	assert.equal(await customer.page.getByRole("button", { name: "Make Payment" }).count(), 0);
	const { rows: [request] } = await pool.query("select id,service_charge_paise from customer_booking_requests");
	assert.equal(request.service_charge_paise, 12500);
	const { rows: offers } = await pool.query("select technician_id from technician_booking_offers where request_id=$1", [request.id]);
	assert.deepEqual(offers.map(({ technician_id }) => technician_id).sort(), [first.technicianId, second.technicianId, third.technicianId].sort());
	await Promise.all([first, second, third].map(({ page }) => page.getByRole("button", { name: "Accept", exact: true }).waitFor()));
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
		await gate.query("commit");
	} finally {
		await gate.query("rollback");
		gate.release();
	}
	await first.page.getByText("Waiting for payment", { exact: true }).waitFor();
	await second.page.getByText("This request is no longer open.", { exact: true }).waitFor();
	await third.page.getByText("No incoming requests", { exact: true }).waitFor();
	const { rows: held } = await pool.query("select technician_id,coins from booking_reservations where request_id=$1", [request.id]);
	assert.deepEqual(held, [{ technician_id: first.technicianId, coins: "2.50" }]);
	assert.equal(await first.page.getByText("Privacy Test Street").count(), 0);
	assert.equal(await customer.page.getByText("First Technician").count(), 0);
	t.diagnostic("Two PostgreSQL transactions contended for the same request; the first technician won.");

	await customer.context.route("https://checkout.razorpay.com/v1/checkout.js", (route: any) => route.fulfill({
		contentType: "application/javascript",
		body: "window.Razorpay = class { constructor(options) { this.options = options; } open() { window.__bookingCheckout = this.options; } };",
	}));
	await customer.page.getByRole("button", { name: "Make Payment" }).click();
	await customer.page.waitForFunction("Boolean(window.__bookingCheckout)");
	assert.ok(order);
	assert.equal(order.amount, 12500);
	const signature = createHmac("sha256", razorpaySecret).update(`${order.id}|pay_Browser`).digest("hex");
	await customer.page.evaluate(`window.__bookingCheckout.handler(${JSON.stringify({
		razorpay_order_id: order.id, razorpay_payment_id: "pay_Browser", razorpay_signature: signature,
	})})`);
	await customer.page.getByText("Payment verified — booking confirmed.", { exact: true }).waitFor();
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

	const buyer = await seedTechnician("Coin Buyer", { offer: false });
	await pool.query("update technician_wallets set balance=0 where technician_id=$1", [buyer.technicianId]);
	await pool.query("insert into subscription_packages(name, description, price_paise, coins) values ('Classic', 'Starter package', 19900, 15)");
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
	const { rows: [buyerWallet] } = await pool.query("select balance from technician_wallets where technician_id=$1", [buyer.technicianId]);
	assert.equal(buyerWallet.balance, "30.00");
	t.diagnostic("A zero-coin technician bought a package with Test Mode keys alone and recovered a second payment whose checkout callback was missed.");
});

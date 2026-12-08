import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import * as relations from "../../../db/relations.ts";
import * as schema from "../../../db/schema.ts";
import { checkoutProofInput, packageInput } from "./model.ts";
import {
	type GatewayPayment,
	getRazorpayTestAccess,
	matchesCapturedPayment,
	validRazorpaySignature,
} from "./razorpay.server.ts";
import { handleSubscriptionWebhook } from "./webhook.server.ts";

const captured: GatewayPayment = {
	id: "pay_TEST123",
	order_id: "order_TEST123",
	amount: 19900,
	currency: "INR",
	status: "captured",
	amount_refunded: 0,
};

test("wallet checkout needs Test Mode API keys but does not depend on webhook setup", () => {
	const keys = { RAZORPAY_KEY_ID: " rzp_test_Wallet123 ", RAZORPAY_KEY_SECRET: " fixture-key " };
	assert.deepEqual(getRazorpayTestAccess(keys), { ok: true, keyId: "rzp_test_Wallet123", secret: "fixture-key" });
	assert.deepEqual(getRazorpayTestAccess({ ...keys, RAZORPAY_KEY_SECRET: "" }), { ok: false, reason: "missing-keys" });
	assert.deepEqual(getRazorpayTestAccess({ ...keys, RAZORPAY_KEY_ID: "rzp_live_Wallet123" }), { ok: false, reason: "test-mode-only" });
});

test("package amounts are exact, positive, and exclude client payment fields", () => {
	const packageFields = {
		name: "Classic",
		description: "",
		price: "199.05",
		coins: "15.50",
	};
	assert.equal(packageInput.parse(packageFields).price, 19905);
	for (const price of ["0.99", "-1", "100.005", "1e5"]) {
		assert.equal(
			packageInput.safeParse({ ...packageFields, price }).success,
			false,
		);
	}
	for (const coins of ["0.00", "-2", "1.555"]) {
		assert.equal(
			packageInput.safeParse({ ...packageFields, coins }).success,
			false,
		);
	}
	assert.equal(
		checkoutProofInput.safeParse({
			orderId: captured.order_id,
			paymentId: captured.id,
			signature: "a".repeat(64),
			amount: 1,
		}).success,
		false,
	);
});

test("payment proof binds the order and enforces exact captured INR amount", () => {
	const payload = `${captured.order_id}|${captured.id}`;
	const secret = "test-signature-secret";
	const signature = createHmac("sha256", secret).update(payload).digest("hex");
	assert.equal(validRazorpaySignature(payload, signature, secret), true);
	assert.equal(validRazorpaySignature(`${payload}x`, signature, secret), false);
	assert.equal(validRazorpaySignature(payload, "broken", secret), false);
	const order = {
		providerOrderId: captured.order_id,
		pricePaise: captured.amount,
	};
	assert.equal(matchesCapturedPayment(order, captured), true);
	for (const update of [
		{ order_id: "order_OTHER" },
		{ amount: 100 },
		{ currency: "USD" },
		{ status: "authorized" },
		{ amount_refunded: 100 },
	]) {
		assert.equal(
			matchesCapturedPayment(order, { ...captured, ...update }),
			false,
		);
	}
});

test("webhook settles only signed capture events and asks Razorpay to retry on failure", async () => {
	const config = { webhookSecret: "synthetic-webhook-signing-secret" };
	const body = JSON.stringify({
		event: "payment.captured",
		payload: { payment: { entity: captured } },
	});
	function request(payload: string, signedPayload = payload) {
		return new Request(
			"https://example.test/api/razorpay/subscription-webhook",
			{
				method: "POST",
				body: payload,
				headers: {
					"X-Razorpay-Signature": createHmac("sha256", config.webhookSecret)
						.update(signedPayload)
						.digest("hex"),
				},
			},
		);
	}
	let settled = 0;
	const settle = async (payment: GatewayPayment) => {
		settled += 1;
		assert.deepEqual(payment, captured);
		return "paid" as const;
	};
	assert.equal(
		(await handleSubscriptionWebhook(request(`${body} `, body), config, settle))
			.status,
		401,
	);
	assert.equal(
		(
			await handleSubscriptionWebhook(
				request('{"event":"payment.failed"}'),
				config,
				settle,
			)
		).status,
		204,
	);
	assert.equal(
		(
			await handleSubscriptionWebhook(
				request('{"event":"payment.captured"}'),
				config,
				settle,
			)
		).status,
		400,
	);
	assert.equal(
		(
			await handleSubscriptionWebhook(
				request(" ".repeat(65_537)),
				config,
				settle,
			)
		).status,
		413,
	);
	assert.equal(settled, 0);
	assert.equal(
		(await handleSubscriptionWebhook(request(body), config, settle)).status,
		204,
	);
	assert.equal(settled, 1);
	assert.equal(
		(
			await handleSubscriptionWebhook(request(body), config, async () => {
				throw new Error("Simulated temporary storage failure.");
			})
		).status,
		503,
	);
});

interface Sandbox {
	exec(query: string): Promise<unknown>;
	query(
		query: string,
		parameters?: unknown[],
		config?: {
			rowMode?: "array";
			parsers?: Record<number, (value: string) => string>;
		},
	): Promise<{ rows: unknown[] }>;
	close(): Promise<void>;
}
const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("migration and wallet settlement use real SQL and credit an order at most once", {
	skip: pglite
		? undefined
		: "Set TECHNOSYS_CUSTOMERS_TEST_PGLITE to PGlite dist/index.js",
}, async (t) => {
	assert.ok(pglite);
	const { PGlite } = (await import(pathToFileURL(pglite).href)) as {
		PGlite: new () => Sandbox;
	};
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	await sandbox.exec("create table technician_profiles (id uuid primary key)");
	const migration = await readFile(
		"drizzle/0006_technician_subscription_packages.sql",
		"utf8",
	);
	await sandbox.exec(migration);
	const technician = "00000000-0000-4000-8000-000000000001";
	const other = "00000000-0000-4000-8000-000000000002";
	const plan = "00000000-0000-4000-8000-000000000003";
	await sandbox.query(
		"insert into technician_profiles (id) values ($1), ($2)",
		[technician, other],
	);
	await sandbox.query(
		"insert into subscription_packages (id, name, description, price_paise, coins) values ($1, 'Classic', '', 19900, 15.50)",
		[plan],
	);
	await sandbox.query(
		`insert into subscription_purchases
		(technician_id, package_id, package_name, price_paise, coins, provider_order_id)
		values ($1, $2, 'Classic', 19900, 15.50, $3), ($1, $2, 'Classic', 19900, 0.55, 'order_SECOND')`,
		[technician, plan, captured.order_id],
	);
	await sandbox.query(
		"update subscription_packages set price_paise=24900, coins=20, is_active=false where id=$1",
		[plan],
	);

	const client = Object.assign(new Client(), {
		query: (
			value: string | { text: string; rowMode?: "array" },
			parameters: unknown[] = [],
		) =>
			sandbox.query(
				typeof value === "string" ? value : value.text,
				parameters,
				{
					rowMode: typeof value === "string" ? undefined : value.rowMode,
					parsers: { 1184: (text) => text },
				},
			),
	});
	const database = drizzle(client, { schema: { ...schema, ...relations } });
	const prior = process.env.DATABASE_URL;
	const priorJwt = process.env.JWT_SECRET;
	const priorOtp = process.env.OTP_SECRET;
	process.env.DATABASE_URL = "postgres://unused:unused@127.0.0.1:1/unused";
	process.env.JWT_SECRET = "unused-test-secret-for-isolated-db";
	process.env.OTP_SECRET = "unused-test-secret-for-isolated-db";
	t.after(() => {
		for (const [name, value] of Object.entries({
			DATABASE_URL: prior,
			JWT_SECRET: priorJwt,
			OTP_SECRET: priorOtp,
		})) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	});
	const { applyCapturedPayment, checkOwnedPurchase } = await import("./store.server.ts");
	assert.equal(
		await applyCapturedPayment(captured, other, database),
		"unknown",
	);
	assert.equal(
		await applyCapturedPayment(
			{ ...captured, amount: 10 },
			technician,
			database,
		),
		"invalid",
	);
	assert.equal(
		await applyCapturedPayment(captured, technician, database),
		"paid",
	);
	assert.equal(
		await applyCapturedPayment(captured, undefined, database),
		"paid",
	);
	assert.equal(
		await applyCapturedPayment(
			{ ...captured, id: "pay_OTHER" },
			undefined,
			database,
		),
		"invalid",
	);
	const pending = await sandbox.query("select id from subscription_purchases where provider_order_id='order_SECOND'");
	const [second] = pending.rows as { id: string }[];
	assert.ok(second);
	const secondId = second.id;
	const unexpected = () => { throw new Error("Should not contact Razorpay"); };
	assert.equal(await checkOwnedPurchase(other, secondId, unexpected, database), "unavailable");
	assert.equal(await checkOwnedPurchase(technician, secondId, async () => [
		{ ...captured, order_id: "order_SECOND", id: "pay_SECOND", status: "authorized" },
		{ ...captured, order_id: "order_SECOND", id: "pay_WRONGAMOUNT", amount: 1 },
	], database), "pending");
	assert.equal(await checkOwnedPurchase(technician, secondId, async (orderId) => {
		assert.equal(orderId, "order_SECOND");
		return [{ ...captured, order_id: orderId, id: "pay_SECOND" }];
	}, database), "paid");
	assert.equal(await checkOwnedPurchase(technician, secondId, unexpected, database), "paid");
	const { rows } = await sandbox.query(
		"select balance::text from technician_wallets",
	);
	assert.deepEqual(rows, [{ balance: "16.05" }]);
});

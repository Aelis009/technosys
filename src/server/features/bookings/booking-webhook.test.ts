import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { handleBookingWebhook } from "./booking-webhook.server.ts";
import { getBookingRazorpayConfig } from "./booking-razorpay.server.ts";

test("booking webhook verifies the raw signature and sends only bound payment identifiers to the verifier", async () => {
	const config = { keyId: "rzp_test_test", secret: "test-key", webhookSecret: "booking-hook", checkoutEnabled: false };
	const payload = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: {
		id: "pay_Booking", order_id: "order_Booking", amount: 1, status: "authorized",
	} } } });
	const signature = createHmac("sha256", config.webhookSecret).update(payload).digest("hex");
	const request = (body: string) => new Request("https://example.invalid/api/razorpay/booking-webhook", {
		method: "POST", headers: { "X-Razorpay-Signature": signature }, body,
	});
	let calls = 0;
	const verify = async (order: string, payment: string) => {
		calls++;
		assert.deepEqual([order, payment], ["order_Booking", "pay_Booking"]);
		return "paid" as const;
	};
	assert.equal((await handleBookingWebhook(request(`${payload} `), config, verify)).status, 401);
	assert.equal(calls, 0);
	assert.equal((await handleBookingWebhook(request(payload), config, async () => "awaiting_capture")).status, 503);
	assert.equal((await handleBookingWebhook(request(payload), config, verify)).status, 204);
	assert.equal(calls, 1);
});

test("only local development Test Mode can book without a webhook secret", async (t) => {
	const vars = {
		NODE_ENV: "development", DATABASE_URL: "postgres://fixture:fixture@localhost/fixture",
		JWT_SECRET: "test-only-jwt-secret-at-least-thirty-two", OTP_SECRET: "test-only-otp-secret-at-least-thirty-two",
		RAZORPAY_KEY_ID: "rzp_test_Fixture", RAZORPAY_KEY_SECRET: "fixture",
		RAZORPAY_BOOKING_WEBHOOK_SECRET: "", RAZORPAY_BOOKING_CHECKOUT_ENABLED: "1",
	};
	for (const [name, value] of Object.entries(vars)) {
		const previous = process.env[name];
		process.env[name] = value;
		t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
	}
	assert.equal(getBookingRazorpayConfig()?.checkoutEnabled ?? false, false);
	const local = getBookingRazorpayConfig(true);
	assert.equal(local?.checkoutEnabled, true);
	assert.equal((await handleBookingWebhook(new Request("http://localhost"), local)).status, 503);
	process.env.RAZORPAY_KEY_ID = "rzp_live_Fixture";
	assert.equal(getBookingRazorpayConfig(true), null);
	process.env.RAZORPAY_KEY_ID = vars.RAZORPAY_KEY_ID;
	process.env.NODE_ENV = "production";
	assert.equal(getBookingRazorpayConfig(true), null);
});

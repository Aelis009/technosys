import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { handleBookingWebhook } from "./booking-webhook.server.ts";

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

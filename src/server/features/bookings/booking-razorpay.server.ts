import { z } from "zod";
import { getServerEnv } from "../../env.ts";
import { orderIdSchema, paymentIdSchema } from "../subscriptions/model.ts";
import { gatewayRequest, getGatewayPayment, listGatewayOrderPayments } from "../subscriptions/razorpay.server.ts";

export function getBookingRazorpayConfig(localDevelopment = false) {
	const env = getServerEnv();
	const keyId = env.RAZORPAY_KEY_ID?.trim();
	const secret = env.RAZORPAY_KEY_SECRET?.trim();
	const webhookSecret = env.RAZORPAY_BOOKING_WEBHOOK_SECRET?.trim();
	const localTest = localDevelopment && env.NODE_ENV === "development";
	if (!keyId || !/^rzp_test_[A-Za-z0-9]+$/.test(keyId) || !secret || (!webhookSecret && !localTest)) return null;
	return { keyId, secret, webhookSecret, checkoutEnabled: env.RAZORPAY_BOOKING_CHECKOUT_ENABLED === "1" };
}

const orderSchema = z.object({
	id: orderIdSchema,
	amount: z.number().int().positive(),
	currency: z.literal("INR"),
	receipt: z.string(),
});
const refundId = z.string().regex(/^rfnd_[A-Za-z0-9]{1,48}$/);
const refundSchema = z.object({
	id: refundId,
	payment_id: paymentIdSchema,
	amount: z.number().int().positive(),
	currency: z.literal("INR"),
	status: z.enum(["pending", "processed", "failed"]),
});

export function bookingRazorpay(config: NonNullable<ReturnType<typeof getBookingRazorpayConfig>>) {
	return {
		keyId: config.keyId,
		async createOrder(amount: number, receipt: string) {
			const order = orderSchema.parse(await gatewayRequest(config, "orders", {
				amount, currency: "INR", receipt, partial_payment: false,
			}));
			if (order.amount !== amount || order.receipt !== receipt) throw new Error("Booking order mismatch.");
			return order.id;
		},
		fetchPayment: (id: string) => getGatewayPayment(config, id),
		orderPayments: (id: string) => listGatewayOrderPayments(config, id),
		async createRefund(paymentId: string, amount: number, key: string) {
			return refundSchema.parse(await gatewayRequest(
				config, `payments/${paymentIdSchema.parse(paymentId)}/refund`,
				{ amount, speed: "normal", receipt: key }, { "X-Refund-Idempotency": key },
			));
		},
		async fetchRefund(paymentId: string, id: string) {
			return refundSchema.parse(await gatewayRequest(config, `payments/${paymentIdSchema.parse(paymentId)}/refunds/${refundId.parse(id)}`));
		},
	};
}

export type BookingGateway = ReturnType<typeof bookingRazorpay>;

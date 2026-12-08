import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getServerEnv } from "../../env.ts";
import { orderIdSchema, paymentIdSchema } from "./model.ts";

export function getRazorpayTestAccess(env: Pick<ReturnType<typeof getServerEnv>, "RAZORPAY_KEY_ID" | "RAZORPAY_KEY_SECRET"> = getServerEnv()) {
	const keyId = env.RAZORPAY_KEY_ID?.trim();
	const secret = env.RAZORPAY_KEY_SECRET?.trim();
	if (!keyId || !secret) return { ok: false as const, reason: "missing-keys" as const };
	if (!/^rzp_test_[A-Za-z0-9]+$/.test(keyId)) return { ok: false as const, reason: "test-mode-only" as const };
	return { ok: true as const, keyId, secret };
}

export function getRazorpayTestConfig() {
	const env = getServerEnv();
	const access = getRazorpayTestAccess(env);
	const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim();
	return access.ok && webhookSecret
		? { keyId: access.keyId, secret: access.secret, webhookSecret }
		: null;
}
type GatewayCredentials = Pick<Extract<ReturnType<typeof getRazorpayTestAccess>, { ok: true }>, "keyId" | "secret">;

export function validRazorpaySignature(
	payload: string | Buffer,
	signature: string,
	secret: string,
) {
	return (
		/^[0-9a-f]{64}$/i.test(signature) &&
		timingSafeEqual(
			createHmac("sha256", secret).update(payload).digest(),
			Buffer.from(signature, "hex"),
		)
	);
}

export async function gatewayRequest(config: GatewayCredentials, path: string, body?: object, headers?: Record<string, string>) {
	const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
		method: body ? "POST" : "GET",
		headers: {
			...headers,
			Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.secret}`).toString("base64")}`,
			"Content-Type": "application/json",
		},
		body: body ? JSON.stringify(body) : undefined,
		redirect: "error",
		signal: AbortSignal.timeout(8_000),
	});
	if (!response.ok) {
		await response.body?.cancel();
		throw new Error("Razorpay request failed.");
	}
	return response.json() as Promise<unknown>;
}

export const gatewayPaymentSchema = z.object({
	id: paymentIdSchema,
	order_id: orderIdSchema,
	amount: z.number().int().positive(),
	currency: z.string(),
	status: z.string(),
	amount_refunded: z.number().int().nonnegative(),
});
export type GatewayPayment = z.infer<typeof gatewayPaymentSchema>;

export function matchesCapturedPayment(
	order: { providerOrderId: string; pricePaise: number },
	payment: GatewayPayment,
) {
	return (
		payment.order_id === order.providerOrderId &&
		payment.amount === order.pricePaise &&
		payment.currency === "INR" &&
		payment.status === "captured" &&
		payment.amount_refunded === 0
	);
}

export async function createGatewayOrder(
	config: GatewayCredentials,
	amount: number,
	receipt: string,
) {
	const order = z
		.object({
			id: orderIdSchema,
			amount: z.number(),
			currency: z.literal("INR"),
		})
		.parse(
			await gatewayRequest(config, "orders", {
				amount,
				currency: "INR",
				receipt,
			}),
		);
	if (order.amount !== amount)
		throw new Error("Razorpay order amount mismatch.");
	return order.id;
}

export async function getGatewayPayment(config: GatewayCredentials, id: string) {
	return gatewayPaymentSchema.parse(
		await gatewayRequest(config, `payments/${paymentIdSchema.parse(id)}`),
	);
}

export async function listGatewayOrderPayments(config: GatewayCredentials, orderId: string) {
	const result = await gatewayRequest(config, `orders/${orderIdSchema.parse(orderId)}/payments`);
	return z.object({ items: z.array(gatewayPaymentSchema) }).parse(result).items;
}

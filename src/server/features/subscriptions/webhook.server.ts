import { Buffer } from "node:buffer";
import { z } from "zod";
import {
	type GatewayPayment,
	gatewayPaymentSchema,
	getRazorpayTestConfig,
	validRazorpaySignature,
} from "./razorpay.server.ts";

const maxBytes = 64 * 1024;
const capturedEvent = z.object({
	payload: z.object({ payment: z.object({ entity: gatewayPaymentSchema }) }),
});

export async function readSignedRazorpayWebhook(request: Request, webhookSecret: string): Promise<unknown> {
	const signature = request.headers.get("X-Razorpay-Signature");
	if (!signature || !/^[0-9a-f]{64}$/i.test(signature))
		return new Response(null, { status: 401 });
	const reader = request.body?.getReader();
	if (!reader) return new Response(null, { status: 400 });
	const chunks: Uint8Array[] = [];
	let bytes = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > maxBytes) {
				await reader.cancel();
				return new Response(null, { status: 413 });
			}
			chunks.push(value);
		}
	} catch {
		return new Response(null, { status: 400 });
	} finally {
		reader.releaseLock();
	}
	const payload = Buffer.concat(chunks, bytes);
	if (!validRazorpaySignature(payload, signature, webhookSecret))
		return new Response(null, { status: 401 });
	try {
		return JSON.parse(payload.toString("utf8")) as unknown;
	} catch {
		return new Response(null, { status: 400 });
	}
}

export async function handleSubscriptionWebhook(
	request: Request,
	config: { webhookSecret: string } | null = getRazorpayTestConfig(),
	settle = async (payment: GatewayPayment) => {
		const { applyCapturedPayment } = await import("./store.server.ts");
		return applyCapturedPayment(payment);
	},
) {
	if (!config) return new Response(null, { status: 503 });
	const event = await readSignedRazorpayWebhook(request, config.webhookSecret);
	if (event instanceof Response) return event;
	let payment: z.infer<typeof gatewayPaymentSchema>;
	try {
		const { event: name } = z.object({ event: z.string() }).parse(event);
		if (name !== "payment.captured") return new Response(null, { status: 204 });
		payment = capturedEvent.parse(event).payload.payment.entity;
	} catch {
		return new Response(null, { status: 400 });
	}
	try {
		const outcome = await settle(payment);
		if (outcome === "invalid") {
			console.error("Subscription webhook payment does not match its order.");
			return new Response(null, { status: 409 });
		}
		return new Response(null, { status: 204 });
	} catch {
		console.error("Unable to apply subscription payment webhook.");
		return new Response(null, { status: 503 });
	}
}

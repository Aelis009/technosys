import { z } from "zod";
import { orderIdSchema, paymentIdSchema } from "../subscriptions/model.ts";
import { readSignedRazorpayWebhook } from "../subscriptions/webhook.server.ts";
import { bookingRazorpay, getBookingRazorpayConfig } from "./booking-razorpay.server.ts";

const capturedEvent = z.object({
	payload: z.object({ payment: z.object({ entity: z.object({ id: paymentIdSchema, order_id: orderIdSchema }) }) }),
});

export async function handleBookingWebhook(
	request: Request,
	config: ReturnType<typeof getBookingRazorpayConfig> = getBookingRazorpayConfig(),
	verify = async (orderId: string, paymentId: string) => {
		if (!config) return "unknown";
		const { db } = await import("../../../db/index.ts");
		const { verifyBookingPayment } = await import("./booking-payments.server.ts");
		return verifyBookingPayment(db, bookingRazorpay(config), { orderId, paymentId });
	},
) {
	if (!config?.webhookSecret) return new Response(null, { status: 503 });
	const payload = await readSignedRazorpayWebhook(request, config.webhookSecret);
	if (payload instanceof Response) return payload;
	const event = z.object({ event: z.string() }).safeParse(payload);
	if (!event.success) return new Response(null, { status: 400 });
	if (event.data.event !== "payment.captured") return new Response(null, { status: 204 });
	const parsed = capturedEvent.safeParse(payload);
	if (!parsed.success) return new Response(null, { status: 400 });
	try {
		const { id, order_id } = parsed.data.payload.payment.entity;
		const result = await verify(order_id, id);
		if (result === "invalid") return new Response(null, { status: 409 });
		if (result === "awaiting_capture") return new Response(null, { status: 503 });
		// Both Razorpay webhook URLs receive account-level events. Unknown orders may be wallet purchases.
		return new Response(null, { status: 204 });
	} catch {
		return new Response(null, { status: 503 });
	}
}

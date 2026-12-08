import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/razorpay/booking-webhook")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const { handleBookingWebhook } = await import("#/server/features/bookings/booking-webhook.server");
				return handleBookingWebhook(request);
			},
		},
	},
});

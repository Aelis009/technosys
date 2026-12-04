import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/razorpay/subscription-webhook")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const { handleSubscriptionWebhook } = await import(
					"#/server/features/subscriptions/webhook.server"
				);
				return handleSubscriptionWebhook(request);
			},
		},
	},
});

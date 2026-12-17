import handler from "@tanstack/react-start/server-entry";
import { withRequestDatabase } from "./db/index.ts";
import { readSessionToken } from "./server/auth/session.ts";
import { withBookingNotifications } from "./server/booking-notifications.server.ts";
import { BookingSockets } from "./server/cloudflare-booking-sockets.ts";

export { BookingSockets };

type Env = {
	BOOKING_SOCKETS: {
		getByName(name: string): { fetch(request: Request): Promise<Response> };
	};
};

export default {
	fetch(request: Request, env: Env, context: { waitUntil(task: Promise<unknown>): void }) {
		const url = new URL(request.url);
		const room = (userId: string) => env.BOOKING_SOCKETS.getByName(userId);
		if (request.method === "GET" && url.pathname === "/api/events") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
			}
			if (request.headers.get("Origin") !== url.origin) {
				return new Response(null, { status: 403 });
			}
			return withRequestDatabase(async (close) => {
				const token = request.headers.get("Cookie")?.match(/(?:^|;\s*)technosys_session=([^;]*)/)?.[1];
				try {
					const session = await readSessionToken(token);
					if (session.status !== "authenticated" || !session.user.roles.includes("customer")) {
						return new Response(null, { status: 401 });
					}
					return await room(session.user.id).fetch(request);
				} finally {
					context.waitUntil(close());
				}
			});
		}

		return withRequestDatabase(async (close) => {
			let response: Response;
			try {
				response = await withBookingNotifications((customerId) => {
					const message = new Request("https://booking-sockets.internal/accepted", { method: "POST" });
					context.waitUntil(Promise.resolve().then(() => room(customerId).fetch(message)).then((result) => {
						if (!result.ok) throw new Error("Booking notification was not accepted.");
					}).catch(() => {
						console.error("Could not publish the booking update; polling will refresh it.");
					}));
				}, () => handler.fetch(request));
			} catch (error) {
				context.waitUntil(close());
				throw error;
			}

			if (!response.body) {
				context.waitUntil(close());
				return response;
			}

			// TanStack can still be loading data after the response starts streaming.
			const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
			context.waitUntil(response.body.pipeTo(writable).catch(() => {}).finally(close));
			return new Response(readable, response);
		});
	},
};

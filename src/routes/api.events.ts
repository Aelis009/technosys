import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/events")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const site = request.headers.get("Sec-Fetch-Site");
				const origin = request.headers.get("Origin");
				if ((site && site !== "same-origin" && site !== "none") || (origin && origin !== new URL(request.url).origin)) {
					return new Response(null, { status: 403 });
				}
				const { getCurrentUser } = await import("#/server/auth/session");
				const { liveUpdatesResponse } = await import("#/server/live-updates.server");
				return liveUpdatesResponse(request, await getCurrentUser());
			},
		},
	},
});

import type { DurableObjectState } from "@cloudflare/workers-types";

const { WebSocketPair } = globalThis as typeof globalThis & Pick<typeof import("@cloudflare/workers-types"), "WebSocketPair">;

export class BookingSockets {
	constructor(private readonly ctx: DurableObjectState) {}

	fetch(request: Request): Response {
		if (request.method === "POST") {
			this.bookingAccepted();
			return new Response(null, { status: 204 });
		}
		const { 0: client, 1: server } = new WebSocketPair();
		this.ctx.acceptWebSocket(server);
		const init = { status: 101, webSocket: client };
		return new Response(null, init);
	}

	private bookingAccepted() {
		for (const socket of this.ctx.getWebSockets()) {
			if (socket.readyState !== WebSocket.OPEN) continue;
			try {
				socket.send("booking");
			} catch {
				// A disconnected tab will catch up through its normal refetch.
			}
		}
	}
}

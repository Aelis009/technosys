import { isLiveTopic, type LiveTopic } from "#/lib/live-topics";

export const usesBookingWebSockets = import.meta.env.VITE_BOOKING_WEBSOCKETS === true;

export function connectLiveEvents({ ready, update, disconnected, isCustomer }: {
	ready: () => void;
	update: (topic: LiveTopic) => void;
	disconnected: () => void;
	isCustomer: boolean;
}) {
	if (usesBookingWebSockets) {
		if (!isCustomer || typeof WebSocket === "undefined") return () => {};
		const url = new URL("/api/events", window.location.href);
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
		let socket: WebSocket;
		let retry: number | undefined;
		let stopped = false;
		let delay = 2500;
		function connect() {
			socket = new WebSocket(url);
			socket.addEventListener("open", () => {
				delay = 2500;
				if (!stopped) ready();
			});
			socket.addEventListener("message", (event) => {
				if (!stopped && event.data === "booking") update("booking");
			});
			socket.addEventListener("close", () => {
				if (stopped) return;
				disconnected();
				retry = window.setTimeout(connect, delay);
				delay = Math.min(delay * 2, 30_000);
			});
		}
		connect();
		return () => {
			stopped = true;
			window.clearTimeout(retry);
			socket?.close();
		};
	}
	if (typeof EventSource === "undefined") return () => {};

	const source = new EventSource("/api/events");
	source.addEventListener("sync", ready);
	source.addEventListener("update", (event: MessageEvent) => {
		if (isLiveTopic(event.data)) update(event.data);
	});
	source.addEventListener("error", disconnected);
	return () => source.close();
}

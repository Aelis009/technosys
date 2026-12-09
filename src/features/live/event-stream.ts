import { isLiveTopic, type LiveTopic } from "#/lib/live-topics";

export function connectLiveEvents({ ready, update, disconnected }: {
	ready: () => void;
	update: (topic: LiveTopic) => void;
	disconnected: () => void;
}) {
	if (typeof EventSource === "undefined") return () => {};

	const source = new EventSource("/api/events");
	source.addEventListener("sync", ready);
	source.addEventListener("update", (event: MessageEvent) => {
		if (isLiveTopic(event.data)) update(event.data);
	});
	source.addEventListener("error", disconnected);
	return () => source.close();
}

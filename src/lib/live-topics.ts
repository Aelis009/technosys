export const liveTopics = ["catalog", "profile", "admin", "wallet", "availability", "supply", "booking", "chat", "session", "analytics"] as const;
export type LiveTopic = (typeof liveTopics)[number];

export function isLiveTopic(value: unknown): value is LiveTopic {
	return typeof value === "string" && (liveTopics as readonly string[]).includes(value);
}

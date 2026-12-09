import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { db } from "#/db";
import { isLiveTopic, type LiveTopic } from "#/lib/live-topics";
import { getServerEnv } from "./env.ts";
import type { AuthenticatedUser } from "./auth/session.ts";

type Notice = { topic: LiveTopic; audience: "public" | "user" | "admin" | "customer" | "technician"; owner?: string };
type Subscriber = { ready: () => void; update: (notice: Notice) => void; disconnected: () => void };
type Listener = {
	client: Client;
	ready: boolean;
	probe?: string;
	probeTimeout?: ReturnType<typeof setTimeout>;
	probeInterval?: ReturnType<typeof setInterval>;
};
const subscribers = new Set<Subscriber>();
let listener: Listener | undefined;

function decodeNotice(value: string | undefined): Notice | null {
	try {
		const data: unknown = JSON.parse(value ?? "");
		if (!data || typeof data !== "object" || !("topic" in data) || !isLiveTopic(data.topic) || !("audience" in data)) return null;
		const { audience, topic } = data;
		if (audience === "user") return "owner" in data && typeof data.owner === "string" ? { topic, audience, owner: data.owner } : null;
		if (audience === "public" || audience === "admin" || audience === "customer" || audience === "technician") return { topic, audience };
	} catch { /* Ignore messages from other database clients that don't follow this format. */ }
	return null;
}

function stop(current: Listener, reconnect: boolean) {
	if (listener !== current) return;
	listener = undefined;
	clearTimeout(current.probeTimeout);
	clearInterval(current.probeInterval);
	void current.client.end().catch(() => {});
	if (reconnect) {
		for (const subscriber of [...subscribers]) subscriber.disconnected();
	}
}

function checkNotifications(current: Listener) {
	if (listener !== current) return;
	const probe = `probe:${randomUUID()}`;
	current.probe = probe;
	current.probeTimeout = setTimeout(() => stop(current, true), 5000);
	// Publish over the application's connection pool. A successful LISTEN query
	// alone does not show that the listener can receive notifications from it.
	void db.execute(sql`
		select pg_notify('technosys_live', ${probe})
		where to_regprocedure('technosys_business_change()') is not null
	`).catch(() => stop(current, true));
}

function start() {
	const env = getServerEnv();
	const client = new Client({
		connectionString: env.REALTIME_DATABASE_URL || env.DATABASE_URL,
		connectionTimeoutMillis: 5000,
		query_timeout: 5000,
	});
	const current: Listener = { client, ready: false };
	listener = current;
	client.on("notification", (event) => {
		if (listener !== current || event.channel !== "technosys_live") return;
		if (current.probe && event.payload === current.probe) {
			current.probe = undefined;
			clearTimeout(current.probeTimeout);
			if (!current.ready) {
				current.ready = true;
				for (const subscriber of subscribers) subscriber.ready();
			}
			return;
		}
		const notice = decodeNotice(event.payload);
		if (notice) for (const subscriber of subscribers) subscriber.update(notice);
	});
	client.on("error", () => stop(current, true));
	client.on("end", () => stop(current, true));
	void client.connect().then(() => {
		if (listener === current) return client.query("LISTEN technosys_live");
	}).then(() => {
		if (listener !== current) return;
		checkNotifications(current);
		current.probeInterval = setInterval(() => checkNotifications(current), 30_000);
	}).catch(() => stop(current, true));
}

function subscribe(subscriber: Subscriber) {
	subscribers.add(subscriber);
	if (!listener) {
		try { start(); } catch { queueMicrotask(subscriber.disconnected); }
	} else if (listener.ready) {
		queueMicrotask(() => { if (subscribers.has(subscriber)) subscriber.ready(); });
	}
	return () => {
		subscribers.delete(subscriber);
		if (listener && subscribers.size === 0) stop(listener, false);
	};
}

function canReceive(notice: Notice, user: AuthenticatedUser | null) {
	if (notice.audience === "public") return notice.topic === "catalog";
	if (!user) return false;
	return notice.audience === "user" ? notice.owner === user.id : user.roles.includes(notice.audience);
}

export function liveUpdatesResponse(request: Request, user: AuthenticatedUser | null) {
	const encoder = new TextEncoder();
	let close = () => {};
	let cleanup = () => {};
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			let closed = false;
			let unsubscribe = () => {};
			let heartbeat: ReturnType<typeof setInterval> | undefined;
			let renewal: ReturnType<typeof setTimeout> | undefined;
			function write(text: string) {
				if (closed) return;
				// Slow tabs can reconnect and fetch fresh state instead of retaining an unbounded buffer.
				if (controller.desiredSize !== null && controller.desiredSize < -32) { close(); return; }
				controller.enqueue(encoder.encode(text));
			}
			cleanup = () => {
				if (closed) return;
				closed = true;
				request.signal.removeEventListener("abort", close);
				clearInterval(heartbeat);
				clearTimeout(renewal);
				unsubscribe();
			};
			close = () => {
				if (closed) return;
				cleanup();
				controller.close();
			};
			if (request.signal.aborted) { close(); return; }
			request.signal.addEventListener("abort", close, { once: true });
			write("retry: 2500\n\n");
			unsubscribe = subscribe({
				ready: () => write("event: sync\ndata: ready\n\n"),
				update: (notice) => {
					if (!canReceive(notice, user)) return;
					write(`event: update\ndata: ${notice.topic}\n\n`);
					if (notice.topic === "session") close();
				},
				disconnected: () => {
					write("retry: 15000\n\n");
					close();
				},
			});
			heartbeat = setInterval(() => write(": heartbeat\n\n"), 15_000);
			// Reconnect periodically so the route checks the session and its roles again.
			renewal = setTimeout(close, 5 * 60_000);
		},
		cancel() {
			cleanup();
		},
	});
	return new Response(stream, {
		headers: {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "private, no-store, no-transform",
			"X-Accel-Buffering": "no",
		},
	});
}

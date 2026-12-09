import { useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useEffectEvent, useRef } from "react";
import { isLiveTopic, type LiveTopic } from "#/lib/live-topics";
import type { AuthState } from "#/server/auth/state";

type Signal = LiveTopic | "sync";
type Handler = (changes: ReadonlySet<Signal>) => void;
type Subscribe = (handler: Handler) => () => void;
const LiveUpdatesContext = createContext<Subscribe | null>(null);
const sessionTopics = ["session"] as const;
const staffTopics: readonly LiveTopic[] = ["catalog", "profile", "wallet", "admin"];
const staffDataRoutes = new Set([
	"/admin/categories", "/admin/categories_/subcategories", "/admin/customers", "/admin/dashboard",
	"/admin/subscriptions", "/admin/technicians", "/admin/technicians_/service-requests",
	"/admin/technicians_/$technicianId", "/technician/profile", "/technician/status", "/technician/subscription",
]);

export function useLiveUpdates(topics: readonly LiveTopic[], refresh: () => unknown, sync = true) {
	const subscribe = useContext(LiveUpdatesContext);
	const load = useEffectEvent(refresh);
	useEffect(() => {
		if (!subscribe) return;
		let running = false;
		let queued = false;
		let active = true;
		async function revalidate() {
			if (running) { queued = true; return; }
			running = true;
			try { await load(); } catch { /* The current view and its manual retry stay usable. */ }
			finally {
				running = false;
				if (queued && active) {
					queued = false;
					void revalidate();
				}
			}
		}
		const unsubscribe = subscribe((changes) => {
			if ((sync && changes.has("sync")) || topics.some((topic) => changes.has(topic))) void revalidate();
		});
		return () => { active = false; unsubscribe(); };
	}, [subscribe, topics, sync]);
}

function RefreshStaffData() {
	const router = useRouter();
	useLiveUpdates(sessionTopics, () => router.invalidate(), false);
	useLiveUpdates(staffTopics, () => {
		const routeId = router.state.matches.at(-1)?.routeId;
		if (routeId && staffDataRoutes.has(routeId)) {
			return router.invalidate({ filter: (match) => match.routeId === routeId });
		}
	});
	return null;
}

export function LiveUpdates({ children }: { children: ReactNode }) {
	const session = useRouterState({ select: (state) => {
		const auth = state.matches[0]?.context.auth as AuthState | undefined;
		return auth?.status === "authenticated" ? `${auth.user.id}:${auth.user.roles.join(",")}` : "public";
	} });
	const listeners = useRef(new Set<Handler>());
	const subscribe = useCallback<Subscribe>((handler) => {
		listeners.current.add(handler);
		return () => { listeners.current.delete(handler); };
	}, []);

	useEffect(() => {
		const changes = new Set<Signal>();
		let scheduled: number | undefined;
		let connected = false;
		function queue(signal: Signal) {
			changes.add(signal);
			if (scheduled !== undefined) return;
			scheduled = window.setTimeout(() => {
				scheduled = undefined;
				const update = new Set(changes);
				changes.clear();
				for (const notify of listeners.current) notify(update);
			}, 75);
		}
		const source = typeof EventSource === "undefined" ? null : new EventSource("/api/events");
		source?.addEventListener("sync", () => { connected = true; queue("sync"); });
		source?.addEventListener("update", (event: MessageEvent) => {
			if (isLiveTopic(event.data)) queue(event.data);
		});
		source?.addEventListener("error", () => { connected = false; });
		const fallback = window.setInterval(() => {
			if (!connected && document.visibilityState !== "hidden") queue("sync");
		}, 3000);
		function onVisible() {
			if (document.visibilityState === "visible" && !connected) queue("sync");
		}
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			source?.close();
			window.clearInterval(fallback);
			if (scheduled !== undefined) window.clearTimeout(scheduled);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [session]);

	return (
		<LiveUpdatesContext.Provider value={subscribe}>
			<RefreshStaffData />
			{children}
		</LiveUpdatesContext.Provider>
	);
}

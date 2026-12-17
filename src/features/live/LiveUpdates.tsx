import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useEffectEvent, useRef } from "react";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { isLiveTopic, type LiveTopic } from "#/lib/live-topics";
import { getSessionStatus, type AuthState } from "#/server/auth/state";
import { connectLiveEvents, usesBookingWebSockets } from "./event-stream";
import { accountScope, refreshLiveQueries } from "./live-query";

type Signal = LiveTopic | "sync" | "fallback";
type Handler = (changes: ReadonlySet<Signal>) => void;
type Subscribe = (handler: Handler) => () => void;
const LiveUpdatesContext = createContext<Subscribe | null>(null);
const sessionTopics = ["session"] as const;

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
			try { await load(); } catch { }
			finally {
				running = false;
				if (queued && active) {
					queued = false;
					void revalidate();
				}
			}				
		}
		const unsubscribe = subscribe((changes) => {
			if ((sync && (changes.has("sync") || changes.has("fallback"))) || topics.some((topic) => changes.has(topic))) {
				void revalidate();
			}
		});
		return () => { active = false; unsubscribe(); };
	}, [subscribe, topics, sync]);
}

function RecheckSession() {
	const router = useRouter();
	const client = useQueryClient();
	const { toast, notify, dismissToast } = useToast();
	const replaced = useRouterState({ select: (state) => {
		const auth = state.matches[0]?.context.auth as AuthState | undefined;
		return auth?.status === "guest" && Boolean(auth.replacedAccount);
	} });
	useEffect(() => {
		if (replaced) notify("error", "Your account was signed in elsewhere. Please sign in again.");
	}, [notify, replaced]);

	useLiveUpdates(sessionTopics, async () => {
		const previous = router.state.matches[0]?.context.auth as AuthState | undefined;
		if (previous?.status !== "authenticated") return;
		const latest = await getSessionStatus();
		if (router.state.matches[0]?.context.auth !== previous || accountScope(previous) === accountScope(latest)) return;

		client.removeQueries({ queryKey: ["account"] });
		if (latest.status === "guest" && latest.replacedAccount) {
			await router.navigate({
				to: latest.replacedAccount === "customer" ? "/customer/login" : "/technician/login",
				replace: true,
			});
		} else {
			await router.invalidate();
		}
	});
	return <Toast message={toast} onDismiss={dismissToast} />;
}

export function LiveUpdates({ children }: { children: ReactNode }) {
	const queryClient = useQueryClient();
	const session = useRouterState({ select: (state) => {
		const auth = state.matches[0]?.context.auth as AuthState | undefined;
		return auth ? accountScope(auth) : null;
	} });
	const isCustomer = useRouterState({ select: (state) => {
		const auth = state.matches[0]?.context.auth as AuthState | undefined;
		return auth?.status === "authenticated" && auth.user.roles.includes("customer");
	} });
	const listeners = useRef(new Set<Handler>());
	const subscribe = useCallback<Subscribe>((handler) => {
		listeners.current.add(handler);
		return () => { listeners.current.delete(handler); };
	}, []);

	useEffect(() => {
		queryClient.removeQueries({
			predicate: ({ queryKey }) => queryKey[0] === "account" && queryKey[1] !== session,
		});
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
				void refreshLiveQueries(
					queryClient, new Set([...update].filter(isLiveTopic)), update.has("sync"), update.has("fallback"),
				);
				for (const notify of listeners.current) notify(update);
			}, 75);
		}
		const disconnect = connectLiveEvents({
			isCustomer,
			ready: () => { connected = true; queue("sync"); },
			update: queue,
			disconnected: () => { connected = false; },
		});
		const fallback = window.setInterval(() => {
			// The lab socket only publishes acceptance. Other changes still need polling.
			if ((!connected || usesBookingWebSockets) && document.visibilityState !== "hidden") queue("fallback");
		}, 3000);
		function onVisible() {
			if (document.visibilityState === "visible") queue(connected && !usesBookingWebSockets ? "session" : "fallback");
		}
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			disconnect();
			window.clearInterval(fallback);
			if (scheduled !== undefined) window.clearTimeout(scheduled);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [queryClient, session, isCustomer]);

	return (
		<LiveUpdatesContext.Provider value={subscribe}>
			<RecheckSession />
			{children}
		</LiveUpdatesContext.Provider>
	);
}

import { queryOptions, type QueryClient, type QueryFunction } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import type { LiveTopic } from "#/lib/live-topics";
import type { AuthState } from "#/server/auth/state";

interface LiveQueryMeta extends Record<string, unknown> {
	liveTopics?: readonly LiveTopic[];
}

declare module "@tanstack/react-query" {
	interface Register {
		queryMeta: LiveQueryMeta;
	}
}

export function accountScope(
	auth: Exclude<AuthState, { status: "authenticated" }> | {
		status: "authenticated";
		user: Pick<Extract<AuthState, { status: "authenticated" }>["user"], "id" | "roles">;
	},
) {
	return auth.status === "authenticated"
		? `${auth.user.id}:${[...auth.user.roles].sort().join(",")}`
		: null;
}

export function useAccountScope() {
	const { auth } = useRouteContext({ from: "__root__" });
	return accountScope(auth);
}

export function liveQuery<T>(
	scope: string | null,
	key: readonly unknown[],
	liveTopics: readonly LiveTopic[],
	queryFn: QueryFunction<T>,
) {
	return queryOptions({
		queryKey: scope === null ? ["public", ...key] : ["account", scope, ...key],
		queryFn,
		meta: { liveTopics },
	});
}

export async function refreshLiveQueries(
	client: QueryClient,
	topics: ReadonlySet<LiveTopic>,
	catchUp: boolean,
	fallback: boolean,
) {
	const matchesTopic = (meta: LiveQueryMeta | undefined) =>
		meta?.liveTopics?.some((topic) => topics.has(topic)) ?? false;
	if (catchUp || topics.size) {
		await client.cancelQueries({
			predicate: (query) => matchesTopic(query.meta) || (catchUp && Boolean(query.meta?.liveTopics?.length)),
		});
	}
	await client.invalidateQueries({
		predicate: (query) => Boolean(query.meta?.liveTopics?.length)
			&& (catchUp || matchesTopic(query.meta) || (fallback && query.isActive())),
	}, { cancelRefetch: false });
}

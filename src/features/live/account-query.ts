import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { getAuthState } from "#/server/auth/state";
import { accountScope, liveQuery } from "./live-query";

export function useLiveAccount() {
	const { auth } = useRouteContext({ from: "__root__" });
	const scope = accountScope(auth);
	const { data } = useQuery({
		...liveQuery(scope ?? "signed-out", ["account-summary"], ["profile", "admin", "wallet"], async ({ signal }) => {
			const latest = await getAuthState({ signal });
			if (latest.status === "unavailable" || accountScope(latest) !== scope) {
				throw new Error("Account details couldn’t be refreshed.");
			}
			return latest;
		}),
		initialData: auth.status === "authenticated" ? auth : undefined,
		enabled: Boolean(scope),
	});
	return data ?? auth;
}

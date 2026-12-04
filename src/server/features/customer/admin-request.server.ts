import type * as session from "../../auth/session.ts";
import type { CustomerSearch } from "./admin-model.ts";
import { listAdminCustomers } from "./admin-store.server.ts";

type CustomerAdminAuth = Pick<
	typeof session,
	"requireRole" | "AuthenticationError" | "AuthorizationError"
>;

export async function loadAdminCustomers(
	search: CustomerSearch,
	{
		getAuth = () => import("../../auth/session.ts"),
		list = listAdminCustomers,
	}: {
		getAuth?: () => Promise<CustomerAdminAuth>;
		list?: typeof listAdminCustomers;
	} = {},
) {
	try {
		const auth = await getAuth();
		const user = await auth.requireRole("admin").catch((error: unknown) => {
			if (error instanceof auth.AuthenticationError) return "guest";
			if (error instanceof auth.AuthorizationError) return "forbidden";
			throw error;
		});
		if (typeof user === "string") return { status: user } as const;
		const customers = await list(search).catch(() => {
			console.error("Unable to load admin customers.");
			return null;
		});
		return {
			status: "admin" as const,
			user: {
				id: user.id,
				name: user.name ?? "Administrator",
				roles: user.roles,
			},
			list: customers,
		};
	} catch {
		console.error("Unable to verify customer administration access.");
		return { status: "unavailable" as const };
	}
}

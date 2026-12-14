import { redirect } from "@tanstack/react-router";
import type { AuthState } from "#/server/auth/state";

export function redirectSignedInCustomer(
	auth: AuthState,
	booking?: { category?: string; service?: string },
) {
	if (auth.status !== "authenticated" || !auth.user.roles.includes("customer"))
		return;

	if (auth.needsCustomerProfile) {
		throw redirect({ to: "/customer/profile", replace: true });
	}
	if (booking?.category && booking.service) {
		throw redirect({
			to: "/",
			search: {
				category: booking.category,
				service: booking.service,
				book: true,
			},
			hash: "services",
			replace: true,
		});
	}
	throw redirect({ to: "/", replace: true });
}

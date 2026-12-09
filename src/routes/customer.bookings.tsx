import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { CustomerBookingPage } from "#/features/customer/CustomerBookingPage";
import { customerBookingsQuery } from "#/features/bookings/booking-queries";
import { accountScope } from "#/features/live/live-query";

export const Route = createFileRoute("/customer/bookings")({
	validateSearch: z.object({ sent: z.boolean().optional().catch(undefined) }),
	beforeLoad: ({ context: { auth } }) => {
		if (auth.status === "guest") throw redirect({ to: "/customer/login" });
		const isCustomer = auth.status === "authenticated" && auth.user.roles.includes("customer")
			&& !auth.user.roles.includes("admin") && !auth.user.roles.includes("technician");
		return { isCustomer };
	},
	loader: ({ context }) => {
		const scope = accountScope(context.auth);
		return context.isCustomer && scope
			? context.queryClient.fetchQuery(customerBookingsQuery(scope)).catch(() => null)
			: null;
	},
	component: BookingRoute,
});

function BookingRoute() {
	const { isCustomer } = Route.useRouteContext();
	const data = Route.useLoaderData();
	const { sent } = Route.useSearch();
	return (
		<PublicLayout>
			{isCustomer ? <CustomerBookingPage initialRequests={data} sent={sent} /> : (
				<p role="alert" className="mx-auto max-w-5xl px-4 py-10">
					This page is only available to customer accounts.
				</p>
			)}
		</PublicLayout>
	);
}

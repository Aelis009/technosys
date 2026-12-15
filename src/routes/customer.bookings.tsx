import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { CustomerBookingPage } from "#/features/customer/CustomerBookingPage";
import { customerBookingsQuery } from "#/features/bookings/booking-queries";
import { accountScope } from "#/features/live/live-query";
import { bookingPageSearch } from "#/server/features/bookings/booking-pagination";

export const Route = createFileRoute("/customer/bookings")({
	validateSearch: z.object({
		sent: z.boolean().optional().catch(undefined),
		view: z.enum(["current", "history"]).optional().catch(undefined),
		page: bookingPageSearch,
	}),
	beforeLoad: ({ context: { auth } }) => {
		if (auth.status === "guest") throw redirect({ to: "/customer/login" });
		const isCustomer = auth.status === "authenticated" && auth.user.roles.includes("customer")
			&& !auth.user.roles.includes("admin") && !auth.user.roles.includes("technician");
		return { isCustomer };
	},
	loaderDeps: ({ search }) => ({ page: search.view === "current" ? 1 : search.page ?? 1 }),
	loader: ({ context, deps: { page } }) => {
		const scope = accountScope(context.auth);
		return context.isCustomer && scope
			? context.queryClient.fetchQuery(customerBookingsQuery(scope, page)).catch(() => null)
			: null;
	},
	component: BookingRoute,
});

function BookingRoute() {
	const { isCustomer } = Route.useRouteContext();
	const data = Route.useLoaderData();
	const { sent, view, page } = Route.useSearch();
	return (
		<PublicLayout>
			{isCustomer ? <CustomerBookingPage initialRequests={data} sent={sent} selectedView={view} page={page} /> : (
				<p role="alert" className="mx-auto max-w-5xl px-4 py-10">
					This page is only available to customer accounts.
				</p>
			)}
		</PublicLayout>
	);
}

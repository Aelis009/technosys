import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { CustomerAddresses } from "#/features/auth/CustomerAddresses";

export const Route = createFileRoute("/customer/profile")({
	beforeLoad: ({ context }) => {
		if (context.auth.status === "guest")
			throw redirect({ to: "/customer/login" });
	},
	component: CustomerProfile,
});

function CustomerProfile() {
	const { auth } = Route.useRouteContext();
	const customerOnly =
		auth.status === "authenticated" &&
		auth.user.roles.includes("customer") &&
		!auth.user.roles.includes("admin") &&
		!auth.user.roles.includes("technician");
	return (
		<PublicLayout>
			<div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
				{auth.status === "unavailable" ? (
					<p role="alert">
						We could not check your session. Please try again later.
					</p>
				) : customerOnly && auth.status === "authenticated" ? (
					<CustomerAddresses initialName={auth.user.name ?? ""} />
				) : (
					<div>
						<p role="alert">
							This page is only available to customer accounts.
						</p>
						<Link to="/" className="text-sm underline">
							Return home
						</Link>
					</div>
				)}
			</div>
		</PublicLayout>
	);
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { IncomingBookingRequests } from "#/features/technician/IncomingBookingRequests";
import { TechnicianStatus } from "#/features/technician/TechnicianStatus";
import { technicianWorkspaceAccess } from "#/features/technician/workspace-access";
import { technicianOffersQuery } from "#/features/bookings/booking-queries";
import { accountScope } from "#/features/live/live-query";

export const Route = createFileRoute("/technician/dashboard")({
	beforeLoad: technicianWorkspaceAccess,
	loader: ({ context: { entry, auth, queryClient } }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.eligible && entry.user.roles.includes("technician")
			? queryClient.fetchQuery(technicianOffersQuery(scope)).catch(() => null)
			: null;
	},
	component: TechnicianIncomingRequests,
});

function TechnicianIncomingRequests() {
	const { entry, pendingVerification } = Route.useRouteContext();
	const data = Route.useLoaderData();
	if (pendingVerification) return <TechnicianStatus />;
	if (entry.status !== "authenticated" || !entry.user.roles.includes("technician") || !entry.eligible) {
		return (
			<PublicLayout>
				<p role="alert">{entry.status === "unavailable" ? "Session unavailable. Please try again later." : "You do not have permission to view this page."}</p>
			</PublicLayout>
		);
	}
	return (
		<TechnicianLayout
			user={{
				...entry.user,
				technicianStatus: entry.profile,
				profileImageUrl: entry.profile?.hasPhoto ? `/api/technician/profile-photo/${entry.profile.id}` : null,
			}}
			pageTitle="Incoming Requests"
			pageActions={<Link to="/technician/bookings" search={{ view: "active" }} className="text-sm font-semibold text-brand-700 underline">View bookings</Link>}
		>
			<IncomingBookingRequests initial={data} />
		</TechnicianLayout>
	);
}

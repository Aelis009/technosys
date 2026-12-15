import { createFileRoute } from "@tanstack/react-router";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { AvailabilityScheduleEditor } from "#/features/technician/AvailabilityScheduleEditor";
import { TechnicianStatus } from "#/features/technician/TechnicianStatus";
import { technicianWorkspaceAccess } from "#/features/technician/workspace-access";
import { getOwnAvailabilitySchedule } from "#/server/features/technician/availabilitySchedule";

export const Route = createFileRoute("/technician/availability")({
	beforeLoad: technicianWorkspaceAccess,
	loader: ({ context: { entry } }) =>
		entry.status === "authenticated" &&
		entry.user.roles.includes("technician") &&
		entry.eligible
			? getOwnAvailabilitySchedule({ data: {} }).catch(() => null)
			: null,
	component: TechnicianAvailability,
});

function TechnicianAvailability() {
	const { entry, pendingVerification } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	if (pendingVerification) return <TechnicianStatus />;
	if (
		entry.status !== "authenticated" ||
		!entry.user.roles.includes("technician") ||
		!entry.eligible
	) {
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);
	}

	return (
		<TechnicianLayout
			user={{
				...entry.user,
				technicianStatus: entry.profile,
				profileImageUrl: entry.profile?.hasPhoto
					? `/api/technician/profile-photo/${entry.profile.id}`
					: null,
			}}
			pageTitle="Availability"
			pageDescription="Choose when you’re available to take service requests."
		>
			<AvailabilityScheduleEditor key={entry.user.id} initial={initial} />
		</TechnicianLayout>
	);
}

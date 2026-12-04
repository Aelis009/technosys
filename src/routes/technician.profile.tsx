import { createFileRoute, redirect } from "@tanstack/react-router";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { UserAvatar } from "#/components/ui/UserAvatar";
import { useLogout } from "#/features/auth/useLogout";
import { getRouteEntry } from "#/server/auth/state";
import { getOwnTechnicianCategories } from "#/server/features/technician/profile";

export const Route = createFileRoute("/technician/profile")({
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loader: ({ context: { entry } }) =>
		entry.status === "authenticated" &&
		entry.user.roles.includes("technician") &&
		entry.eligible
			? getOwnTechnicianCategories().catch(() => null)
			: null,
	component: TechnicianProfile,
});

function TechnicianProfile() {
	const { entry } = Route.useRouteContext();
	const categories = Route.useLoaderData();
	const logout = useLogout();
	if (
		entry.status !== "authenticated" ||
		!entry.user.roles.includes("technician")
	)
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);

	const profileImageUrl = entry.profile?.hasPhoto
		? `/api/technician/profile-photo/${entry.profile.id}`
		: null;
	return (
		<TechnicianLayout
			user={{ ...entry.user, technicianStatus: entry.profile, profileImageUrl }}
			pageTitle="Profile"
		>
			<section className="max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
				<div className="flex items-center gap-4">
					<UserAvatar
						name={entry.user.name}
						imageUrl={profileImageUrl}
						size="lg"
					/>
					<h2 className="text-xl font-semibold">{entry.user.name}</h2>
				</div>
				<dl className="space-y-4 border-t border-slate-200 pt-5">
					{entry.eligible ? (
						<div>
							<dt className="text-sm text-slate-600">Service category</dt>
							<dd className="font-medium">
								{categories?.join(", ") || "Not available"}
							</dd>
						</div>
					) : null}
					<div>
						<dt className="text-sm text-slate-600">Approval status</dt>
						<dd className="font-medium capitalize">
							{entry.profile?.verificationStatus ?? "Not available"}
						</dd>
					</div>
				</dl>
				<div className="border-t border-slate-200 pt-4">
					<Button
						variant="outline"
						onClick={logout.run}
						isLoading={logout.busy}
					>
						Logout
					</Button>
					{logout.error ? (
						<p role="alert" className="mt-2 text-sm">
							{logout.error}
						</p>
					) : null}
				</div>
			</section>
		</TechnicianLayout>
	);
}

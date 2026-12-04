import { createFileRoute, redirect } from "@tanstack/react-router";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import { UserAvatar } from "#/components/ui/UserAvatar";
import { useLogout } from "#/features/auth/useLogout";
import { getRouteEntry } from "#/server/auth/state";

export const Route = createFileRoute("/admin/profile")({
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	component: AdminProfile,
});

function AdminProfile() {
	const { entry } = Route.useRouteContext();
	const logout = useLogout();
	if (entry.status !== "authenticated" || !entry.user.roles.includes("admin"))
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);

	return (
		<AdminLayout user={entry.user} pageTitle="Profile">
			<section
				aria-label="Administrator account"
				className="max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
			>
				<div className="flex items-center gap-4">
					<UserAvatar name={entry.user.name} size="lg" />
					<div className="min-w-0">
						<h2 className="break-words text-xl font-semibold">
							{entry.user.name}
						</h2>
						<p className="text-sm text-slate-600">Administrator</p>
					</div>
				</div>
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
		</AdminLayout>
	);
}

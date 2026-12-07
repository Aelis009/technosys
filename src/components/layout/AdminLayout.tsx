import { useRouteContext } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AdminPendingReviews } from "./AdminPendingReviews";
import { DashboardShell } from "./DashboardShell";
import { getAdminNavItems, type LayoutUser } from "./navigation";

interface AdminLayoutProps {
	user: LayoutUser;
	pendingTechniciansCount?: number;
	pageTitle?: string;
	pageDescription?: string;
	pageActions?: ReactNode;
	children: ReactNode;
}

export function AdminLayout({
	user,
	pendingTechniciansCount,
	pageTitle,
	pageDescription,
	pageActions,
	children,
}: AdminLayoutProps) {
	const { auth } = useRouteContext({ from: "__root__" });
	return (
		<DashboardShell
			homeTo="/admin/dashboard"
			portalTitle="Admin Console"
			portalSubtitle="Administration"
			navLabel="Administrator"
			navItems={getAdminNavItems(pendingTechniciansCount)}
			user={user}
			profileTo="/admin/profile"
			headerSlot={
				auth.status === "authenticated" && auth.user.roles.includes("admin") ? (
					<AdminPendingReviews counts={auth.pendingReviews} />
				) : undefined
			}
			pageTitle={pageTitle}
			pageDescription={pageDescription}
			pageActions={pageActions}
		>
			{children}
		</DashboardShell>
	);
}

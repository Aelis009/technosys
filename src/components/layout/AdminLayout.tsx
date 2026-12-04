import type { ReactNode } from "react";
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
	return (
		<DashboardShell
			homeTo="/admin/dashboard"
			portalTitle="Admin Console"
			portalSubtitle="Administration"
			navLabel="Administrator"
			navItems={getAdminNavItems(pendingTechniciansCount)}
			user={user}
			profileTo="/admin/profile"
			pageTitle={pageTitle}
			pageDescription={pageDescription}
			pageActions={pageActions}
		>
			{children}
		</DashboardShell>
	);
}

import type { ReactNode } from "react";
import { getTechnicianHome } from "#/features/auth/staffHome";
import { DashboardShell } from "./DashboardShell";
import { getTechnicianNavItems, type LayoutUser } from "./navigation";

interface TechnicianLayoutProps {
	user: LayoutUser;
	coinBalance?: string | number | null;
	pageTitle?: string;
	pageDescription?: string;
	pageActions?: ReactNode;
	children: ReactNode;
}

export function TechnicianLayout({
	user,
	coinBalance,
	pageTitle,
	pageDescription,
	pageActions,
	children,
}: TechnicianLayoutProps) {
	const coinBadge = (
		<div
			className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
			title="Coin balance"
		>
			<span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />
			<span>Coins: {coinBalance ?? "—"}</span>
		</div>
	);
	const homeTo = getTechnicianHome(
		user.technicianStatus?.verificationStatus === "approved" &&
			user.technicianStatus.activeStatus === "active",
	);

	return (
		<DashboardShell
			homeTo={homeTo}
			portalTitle="Technician Portal"
			portalSubtitle="Technician Workspace"
			navLabel="Technician"
			navItems={getTechnicianNavItems(user)}
			user={user}
			profileTo="/technician/profile"
			headerSlot={coinBalance != null ? coinBadge : undefined}
			pageTitle={pageTitle}
			pageDescription={pageDescription}
			pageActions={pageActions}
		>
			{children}
		</DashboardShell>
	);
}

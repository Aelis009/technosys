import { Coins } from "lucide-react";
import type { ReactNode } from "react";
import { getTechnicianHome } from "#/features/auth/staffHome";
import { useLiveAccount } from "#/features/live/account-query";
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
	const auth = useLiveAccount();
	const status = auth.status === "authenticated" && auth.user.id === user.id ? auth.technicianStatus : user.technicianStatus;
	const balance = coinBalance ?? status?.coinBalance ?? "—";
	const coinBadge = (
		<div
			className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold tabular-nums text-amber-800 sm:gap-1.5 sm:px-3"
			title="Coin balance"
		>
			<Coins aria-hidden="true" className="size-3.5 shrink-0" />
			<span className="sr-only sm:not-sr-only">Coins:</span>
			<span>{balance}</span>
		</div>
	);
	const homeTo = getTechnicianHome(
		status?.verificationStatus === "approved" && status.activeStatus === "active",
	);

	return (
		<DashboardShell
			homeTo={homeTo}
			portalTitle="Technician Portal"
			portalSubtitle="Technician Workspace"
			navLabel="Technician"
			navItems={getTechnicianNavItems({ ...user, technicianStatus: status })}
			user={user}
			profileTo="/technician/profile"
			headerSlot={coinBadge}
			pageTitle={pageTitle}
			pageDescription={pageDescription}
			pageActions={pageActions}
		>
			{children}
		</DashboardShell>
	);
}

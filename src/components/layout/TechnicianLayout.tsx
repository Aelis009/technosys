import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { CoinAmount } from "#/components/ui/CoinAmount";
import { getTechnicianHome } from "#/features/auth/staffHome";
import { useLiveAccount } from "#/features/live/account-query";
import { DashboardShell } from "./DashboardShell";
import { getTechnicianNavItems, isTechnicianPending, type LayoutUser } from "./navigation";

interface TechnicianLayoutProps {
	user: LayoutUser;
	coinBalance?: string | number | null;
	pageTitle?: string;
	pageDescription?: string;
	pageActions?: ReactNode;
	children: ReactNode;
}

function WalletBalance({ balance, canTopUp }: { balance: string | number; canTopUp: boolean }) {
	const badge = "inline-flex shrink-0 items-center rounded-full border border-indigo-100 bg-linear-to-r from-brand-50 via-white to-violet-50 py-1.5 pl-1.5 shadow-xs sm:pl-2";
	const amount = <CoinAmount amount={balance} />;
	if (!canTopUp) return <span className={`${badge} pr-3`} title="Coin balance">{amount}</span>;

	return (
		<Link
			to="/technician/subscription"
			preload={false}
			title="Top up coins"
			className={`${badge} group gap-1.5 pr-1.5 transition-shadow hover:shadow-md hover:shadow-indigo-100 sm:gap-3`}
		>
			<span className="sr-only">Wallet balance: </span>
			{amount}
			<span className="grid size-6 place-items-center rounded-full bg-linear-to-br from-brand-500 to-violet-600 text-white shadow-sm motion-safe:transition-transform motion-safe:group-hover:scale-110 motion-safe:group-focus-visible:scale-110">
				<Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
				<span className="sr-only">Top up coins</span>
			</span>
		</Link>
	);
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
	const eligible = status?.verificationStatus === "approved" && status.activeStatus === "active";

	return (
		<DashboardShell
			homeTo={getTechnicianHome(eligible)}
			portalTitle="Technician Portal"
			portalSubtitle="Technician Workspace"
			navLabel="Technician"
			navItems={getTechnicianNavItems({ ...user, technicianStatus: status })}
			user={{ ...user, technicianStatus: status }}
			profileTo="/technician/profile"
			headerSlot={isTechnicianPending(status) ? null : <WalletBalance balance={balance} canTopUp={eligible} />}
			pageTitle={pageTitle}
			pageDescription={pageDescription}
			pageActions={pageActions}
		>
			{children}
		</DashboardShell>
	);
}

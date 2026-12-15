import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { useLogout } from "#/features/auth/useLogout";
import { BrandLogo } from "../ui/BrandLogo";
import { Button } from "../ui/Button";
import { UserAvatar } from "../ui/UserAvatar";
import { AppNavLink } from "./AppNavLink";
import { type LogoHome, MobileNavigation } from "./MobileNavigation";
import { isTechnicianPending, type LayoutUser, type NavItem } from "./navigation";

const technicianStatusDot = {
	active: "bg-emerald-600",
	inactive: "bg-slate-500",
	suspended: "bg-rose-600",
};

interface DashboardShellProps {
	homeTo?: LogoHome;
	portalTitle: string;
	portalSubtitle: string;
	navLabel: string;
	navItems: NavItem[];
	user: LayoutUser;
	onLogout?: () => void;
	isLoggingOut?: boolean;
	headerSlot?: ReactNode;
	profileTo?: "/admin/profile" | "/technician/profile";
	sidebarFooter?: ReactNode;
	pageTitle?: string;
	pageDescription?: string;
	pageActions?: ReactNode;
	children: ReactNode;
}

export function DashboardShell({
	homeTo = "/",
	portalTitle,
	portalSubtitle,
	navLabel,
	navItems,
	user,
	onLogout,
	isLoggingOut = false,
	headerSlot,
	profileTo,
	sidebarFooter,
	pageTitle,
	pageDescription,
	pageActions,
	children,
}: DashboardShellProps) {
	const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
	const logout = useLogout();
	onLogout ??= logout.run;
	isLoggingOut ||= logout.busy;
	const mobileDrawerId = useId();
	const showNavbarLogout = !profileTo;
	const mobileMenuButton = (
		<button
			type="button"
			onClick={() => setMobileDrawerOpen(true)}
			aria-label={`Open ${portalTitle} menu`}
			aria-controls={mobileDrawerId}
			aria-expanded={mobileDrawerOpen}
			className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 xl:hidden"
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				className="size-5"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
			>
				<path
					strokeLinecap="round"
					strokeLinejoin="round"
					d="M4 6h16M4 12h16M4 18h16"
				/>
			</svg>
		</button>
	);

	const userSummary = (
		<div className="flex items-center gap-3">
			<UserAvatar name={user.name} imageUrl={user.profileImageUrl} size="md" />
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-semibold text-slate-900">
					{user.name}
				</p>
				<p className="truncate text-xs text-slate-500">
					{user.email ?? user.mobile ?? portalTitle}
				</p>
			</div>
		</div>
	);

	return (
		<div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
			{logout.error ? <p role="alert">{logout.error}</p> : null}
			<a href="#dashboard-content" className="skip-link visually-hidden">
				Skip to dashboard content
			</a>

			<header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
				<div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
					<div className="flex items-center gap-3">
						{!profileTo ? mobileMenuButton : null}

						<Link to={homeTo} className="rounded-lg" aria-label="Technosys home">
							<BrandLogo
								subtitle={portalSubtitle}
								className={user.technicianStatus ? "max-[520px]:[&>span]:hidden" : undefined}
							/>
						</Link>
					</div>

					<nav aria-label={navLabel} className="hidden xl:block">
						<ul className="flex flex-wrap items-center gap-0.5">
							{navItems.map((item) => (
								<li key={item.id}>
									<AppNavLink item={item} />
								</li>
							))}
						</ul>
					</nav>

					<div className="flex min-w-0 items-center gap-2 sm:gap-3">
						{headerSlot}

						{isTechnicianPending(user.technicianStatus) ? (
							<span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
								In review
							</span>
						) : user.technicianStatus ? (
							<span className="shrink-0" title={`Account status: ${user.technicianStatus.activeStatus}`}>
								<span
									aria-hidden="true"
									className={`block size-2.5 rounded-full ${technicianStatusDot[user.technicianStatus.activeStatus]}`}
								/>
								<span className="sr-only">Account status: {user.technicianStatus.activeStatus}</span>
							</span>
						) : null}

						{profileTo ? (
							<Link
								to={profileTo}
								preload={false}
								className={`flex min-w-0 items-center gap-2 rounded-lg py-1 hover:bg-slate-50 sm:px-2 ${user.technicianStatus ? "shrink-0 sm:shrink" : "px-1.5"}`}
							>
								<span className={user.technicianStatus ? "inline-flex shrink-0" : "hidden shrink-0 sm:inline-flex"}>
									<UserAvatar
										name={user.name}
										imageUrl={user.profileImageUrl}
										size="sm"
									/>
								</span>
								<span className={`max-w-36 truncate text-sm font-medium text-slate-700 ${user.technicianStatus ? "max-sm:sr-only" : ""}`}>
									{user.name}
								</span>
							</Link>
						) : (
							<div className="hidden items-center gap-2.5 sm:flex">
								<UserAvatar
									name={user.name}
									imageUrl={user.profileImageUrl}
									size="sm"
								/>
								<span className="max-w-36 truncate text-sm font-medium text-slate-700">
									{user.name}
								</span>
							</div>
						)}

						{profileTo ? mobileMenuButton : null}
						{showNavbarLogout && onLogout ? (
							<Button
								variant="outline"
								size="sm"
								isLoading={isLoggingOut}
								onClick={onLogout}
							>
								Logout
							</Button>
						) : null}
					</div>
				</div>
			</header>

			<div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:px-8">
				<main
					id="dashboard-content"
					tabIndex={-1}
					className="min-w-0 flex-1 outline-none"
				>
					{pageTitle ? (
						<div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
							<div>
								<h1 className="text-2xl font-bold tracking-tight text-slate-900">
									{pageTitle}
								</h1>
								{pageDescription ? (
									<p className="mt-1 text-sm text-slate-600">
										{pageDescription}
									</p>
								) : null}
							</div>
							{pageActions ? (
								<div className="shrink-0">{pageActions}</div>
							) : null}
						</div>
					) : null}

					{children}
				</main>
			</div>

			<MobileNavigation
				homeTo={homeTo}
				id={mobileDrawerId}
				open={mobileDrawerOpen}
				onClose={() => setMobileDrawerOpen(false)}
				items={navItems}
				title={portalTitle}
				headerContent={userSummary}
				footerActions={
					showNavbarLogout && onLogout ? (
						<div className="space-y-3">
							{sidebarFooter}
							<Button
								variant="outline"
								size="sm"
								fullWidth
								isLoading={isLoggingOut}
								onClick={() => {
									setMobileDrawerOpen(false);
									onLogout();
								}}
							>
								Logout
							</Button>
						</div>
					) : (
						sidebarFooter
					)
				}
			/>
		</div>
	);
}

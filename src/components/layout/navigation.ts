import type { ReactNode } from "react";

export interface NavItem {
	id: string;
	label: string;
	to: string;
	hash?: string;
	exact?: boolean;
	comingSoon?: boolean;
	badge?: string | number;
	icon?: ReactNode;
	children?: NavItem[];
}

export interface TechnicianLayoutStatus {
	verificationStatus: "pending" | "approved" | "rejected";
	activeStatus: "active" | "inactive" | "suspended";
	verificationReason?: string | null;
	coinBalance?: string;
}

export interface LayoutUser {
	id: string;
	name: string;
	email?: string | null;
	mobile?: string | null;
	roles: string[];
	profileImageUrl?: string | null;
	technicianStatus?: TechnicianLayoutStatus | null;
}

export function getPublicNavItems(user?: LayoutUser | null): NavItem[] {
	const isCustomerOnly =
		Boolean(user?.roles.includes("customer")) &&
		!user?.roles.includes("admin") &&
		!user?.roles.includes("technician");

	if (isCustomerOnly) {
		return [
			{ id: "home", label: "Home", to: "/", exact: true },
			{ id: "services", label: "Services", to: "/", hash: "services" },
			{
				id: "bookings",
				label: "My Bookings",
				to: "/customer/bookings",
			},
			{ id: "profile", label: "Profile", to: "/customer/profile" },
		];
	}

	return [
		{ id: "home", label: "Home", to: "/", exact: true },
		{ id: "services", label: "Services", to: "/", hash: "services" },
		{ id: "about", label: "About", to: "/", hash: "about" },
		{ id: "contact", label: "Contact", to: "/", hash: "contact" },
	];
}

export function getCustomerNavItems(): NavItem[] {
	return [
		{ id: "home", label: "Home", to: "/", exact: true },
		{ id: "services", label: "Services", to: "/", hash: "services" },
		{
			id: "bookings",
			label: "My Bookings",
			to: "/customer/bookings",
		},
		{ id: "profile", label: "Profile", to: "/customer/profile" },
	];
}

export function isTechnicianPending(status: TechnicianLayoutStatus | null | undefined) {
	return status?.verificationStatus === "pending" && status.activeStatus !== "suspended";
}

export function getTechnicianNavItems(user: LayoutUser): NavItem[] {
	const status: NavItem = {
		id: "status",
		label: "Application status",
		to: "/technician/status",
		exact: true,
	};
	if (
		!isTechnicianPending(user.technicianStatus) &&
		(user.technicianStatus?.verificationStatus !== "approved" ||
			user.technicianStatus.activeStatus !== "active")
	)
		return [status];
	return [
		{
			id: "incoming-requests",
			label: "Incoming Requests",
			to: "/technician/dashboard",
			exact: true,
		},
		{
			id: "availability",
			label: "Availability",
			to: "/technician/availability",
		},
		{
			id: "bookings",
			label: "Bookings",
			to: "/technician/bookings",
		},
		{
			id: "feedback",
			label: "Feedback",
			to: "/technician/feedback",
		},
		{
			id: "analytics",
			label: "My Analytics",
			to: "/technician/analytics",
		},
	];
}

export function getAdminNavItems(pendingTechniciansCount?: number): NavItem[] {
	return [
		{
			id: "dashboard",
			label: "Dashboard",
			to: "/admin/dashboard",
			exact: true,
		},
		{
			id: "technicians",
			label: "Technicians",
			to: "/admin/technicians",
			badge:
				pendingTechniciansCount && pendingTechniciansCount > 0
					? pendingTechniciansCount
					: undefined,
		},
		{
			id: "customers",
			label: "Customers",
			to: "/admin/customers",
		},
		{
			id: "categories",
			label: "Categories",
			to: "/admin/categories",
		},
		{
			id: "subscriptions",
			label: "Subscriptions",
			to: "/admin/subscriptions",
		},
		{
			id: "feedback",
			label: "Feedback",
			to: "/admin/feedback",
		},
		{
			id: "profile",
			label: "Profile",
			to: "/admin/profile",
		},
	];
}

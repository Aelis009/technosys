import { redirect } from "@tanstack/react-router";
import { isTechnicianPending } from "#/components/layout/navigation";
import { type AuthState, getRouteEntry } from "#/server/auth/state";

// Pending applicants can navigate between sections, but loaders still require eligibility.
export function technicianWorkspaceAccess({ context }: { context: { auth: AuthState } }) {
	const entry = getRouteEntry(context.auth);
	if (entry.status === "guest") throw redirect({ to: "/technician/login" });
	const restricted = entry.status === "authenticated" && entry.user.roles.includes("technician") && !entry.eligible;
	if (restricted && !isTechnicianPending(entry.profile)) throw redirect({ to: "/technician/status" });
	return { entry, pendingVerification: restricted };
}

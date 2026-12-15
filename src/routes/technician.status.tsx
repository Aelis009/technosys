import { createFileRoute, redirect } from "@tanstack/react-router";
import { TechnicianStatus } from "#/features/technician/TechnicianStatus";
import { getRouteEntry } from "#/server/auth/state";

export const Route = createFileRoute("/technician/status")({
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (
			entry.status === "authenticated" &&
			entry.user.roles.includes("technician") &&
			entry.eligible
		)
			throw redirect({ to: "/technician/dashboard" });
		return { entry };
	},
	component: TechnicianStatus,
});

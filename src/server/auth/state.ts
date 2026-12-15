import { createServerFn } from "@tanstack/react-start";
import { eq, sql } from "drizzle-orm";
import type { technicianProfiles } from "../../db/schema.ts";
import type { PendingReviewCounts } from "../features/admin/pending-reviews.server.ts";
import type { AuthenticatedUser, SessionState } from "./session.ts";

type SessionTechnicianStatus = Pick<
	typeof technicianProfiles.$inferSelect,
	"verificationStatus" | "activeStatus" | "verificationReason" | "suspensionReason" | "createdAt"
>;
type TechnicianEntryProfile = SessionTechnicianStatus & {
	id: string;
	hasPhoto: boolean;
	coinBalance: string;
};

export type AuthState =
	| Extract<SessionState, { status: "guest" }>
	| { status: "unavailable" }
	| {
			status: "authenticated";
			user: Pick<AuthenticatedUser, "id" | "name" | "roles">;
			needsCustomerProfile: boolean;
			technicianStatus: TechnicianEntryProfile | null;
			canAccessTechnicianDashboard: boolean;
			pendingReviews?: PendingReviewCounts | null;
	  };

export function getRouteEntry(auth: AuthState) {
	if (auth.status !== "authenticated") return auth;
	return {
		status: auth.status,
		user: { ...auth.user, name: auth.user.name ?? "Account" },
		profile: auth.technicianStatus,
		eligible: auth.canAccessTechnicianDashboard,
	};
}

export const getSessionStatus = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { readSession } = await import("./session.ts");
	const session = await readSession();
	if (session.status === "guest") return session;
	const { id, roles } = session.user;
	return { status: "authenticated" as const, user: { id, roles } };
});

export const getAuthState = createServerFn({ method: "GET" }).handler(
	async (): Promise<AuthState> => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		try {
			const { readSession } = await import("./session.ts");
			const { measure } = await import("../performance.server.ts");
			const session = await measure("auth.current-user", readSession);
			if (session.status === "guest") return session;

			const { id, name, roles } = session.user;
			const isTechnician = roles.includes("technician");
			const isCustomerOnly =
				roles.includes("customer") && !roles.includes("admin") && !isTechnician;
			let technicianStatus: TechnicianEntryProfile | null = null;
			let canAccessTechnicianDashboard = false;
			let pendingReviews: PendingReviewCounts | null | undefined;
			if (isTechnician) {
				const { db } = await import("../../db/index.ts");
				const { technicianProfiles, technicianWallets } = await import("../../db/schema.ts");
				const { canAccessTechnicianDashboard: isEligible } = await import(
					"./guards.ts"
				);
				const [profile] = await measure("auth.technician-profile", () =>
					db
						.select({
							id: technicianProfiles.id,
							createdAt: technicianProfiles.createdAt,
							hasPhoto: sql<boolean>`${technicianProfiles.profileImagePublicId} is not null`,
							verificationStatus: technicianProfiles.verificationStatus,
							activeStatus: technicianProfiles.activeStatus,
							verificationReason: technicianProfiles.verificationReason,
							suspensionReason: technicianProfiles.suspensionReason,
							coinBalance: sql<string>`coalesce(${technicianWallets.balance}, 0.00)::text`,
						})
						.from(technicianProfiles)
						.leftJoin(technicianWallets, eq(technicianWallets.technicianId, technicianProfiles.id))
						.where(eq(technicianProfiles.userId, id))
						.limit(1),
				);
				technicianStatus = profile ?? null;
				canAccessTechnicianDashboard = !!profile && isEligible(profile);
			}

			if (roles.includes("admin")) {
				pendingReviews = await measure("admin.pending-reviews", async () => {
					const { db } = await import("../../db/index.ts");
					const { readPendingReviewCounts } = await import(
						"../features/admin/pending-reviews.server.ts"
					);
					return readPendingReviewCounts(db);
				}).catch(() => {
					console.error("Unable to load admin pending review counts.");
					return null;
				});
			}

			return {
				status: "authenticated",
				user: { id, name, roles },
				needsCustomerProfile: isCustomerOnly && !name?.trim(),
				technicianStatus,
				canAccessTechnicianDashboard,
				pendingReviews,
			};
		} catch {
			console.error("Unable to load the current authentication state.");
			return { status: "unavailable" };
		}
	},
);

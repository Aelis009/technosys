import { and, eq, isNull, ne } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { technicianProfiles } from "../../db/schema.ts";
import {
	type AuthenticatedUser,
	AuthorizationError,
	requireRole,
} from "./session.ts";

export interface AuthenticatedTechnician extends AuthenticatedUser {
	technicianProfileId: string;
}

export function canAccessTechnicianDashboard(
	profile: Pick<
		typeof technicianProfiles.$inferSelect,
		"verificationStatus" | "activeStatus"
	>,
): boolean {
	return (
		profile.verificationStatus === "approved" &&
		profile.activeStatus === "active"
	);
}

export async function requireApprovedActiveTechnician(): Promise<AuthenticatedTechnician> {
	const user = await requireRole("technician");

	const [profile] = await db
		.select({
			id: technicianProfiles.id,
			verificationStatus: technicianProfiles.verificationStatus,
			activeStatus: technicianProfiles.activeStatus,
			archivedAt: technicianProfiles.archivedAt,
		})
		.from(technicianProfiles)
		.where(eq(technicianProfiles.userId, user.id))
		.limit(1);

	if (!profile || profile.archivedAt || !canAccessTechnicianDashboard(profile)) {
		throw new AuthorizationError();
	}

	return { ...user, technicianProfileId: profile.id };
}

// Recheck this condition under the row lock as well as before uploads or OTPs.
export const writableTechnicianProfile = and(
	isNull(technicianProfiles.archivedAt),
	ne(technicianProfiles.activeStatus, "suspended"),
	ne(technicianProfiles.verificationStatus, "pending"),
);

export async function requireTechnicianWritable(): Promise<AuthenticatedTechnician> {
	const user = await requireRole("technician");
	const [profile] = await db.select({ id: technicianProfiles.id })
		.from(technicianProfiles).where(and(eq(technicianProfiles.userId, user.id), writableTechnicianProfile)).limit(1);
	if (!profile) throw new AuthorizationError();
	return { ...user, technicianProfileId: profile.id };
}

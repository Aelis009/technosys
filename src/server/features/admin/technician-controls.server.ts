import { and, eq } from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { technicianProfiles as profiles, technicianServiceCategories as grants, technicianControlEvents as events, sessions } from "../../../db/schema.ts";

type Database = Omit<typeof appDb, "$client">;
export type ControlAction = "disable_service" | "enable_service" | "suspend" | "lift_suspension" | "archive" | "restore";
export type ControlInput = { technicianId: string; action: ControlAction; grantId?: string; reason?: string };


export async function applyTechnicianControl(database: Database, actorId: string, input: ControlInput) {
	const reason = input.reason?.trim() || null;
	if (reason && reason.length > 1000) return { success: false as const };
	if (["disable_service", "suspend", "archive"].includes(input.action) && !reason) return { success: false as const };
	return database.transaction(async (tx) => {
		const [profile] = await tx.select().from(profiles).where(eq(profiles.id, input.technicianId)).for("update");
		if (!profile) return { success: false as const };
		if (input.action === "restore") {
			if (!profile.archivedAt) return { success: false as const };
			await tx.update(profiles).set({ archivedAt: null, archiveReason: null, updatedAt: new Date() }).where(eq(profiles.id, profile.id));
		} else {
			if (profile.archivedAt) return { success: false as const };
			switch (input.action) {
				case "archive":
					await tx.update(profiles).set({ archivedAt: new Date(), archiveReason: reason, updatedAt: new Date() }).where(eq(profiles.id, profile.id));
					await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, profile.userId));
					break;
				case "suspend":
					if (profile.verificationStatus !== "approved" || profile.activeStatus === "suspended") return { success: false as const };
					await tx.update(profiles).set({ activeStatus: "suspended", preSuspensionStatus: profile.activeStatus, suspensionReason: reason, updatedAt: new Date() }).where(eq(profiles.id, profile.id));
					break;
				case "lift_suspension":
					if (profile.verificationStatus !== "approved" || profile.activeStatus !== "suspended" || profile.preSuspensionStatus === "suspended") return { success: false as const };
					// Older suspended records have no saved prior state: fail closed to inactive.
					await tx.update(profiles).set({ activeStatus: profile.preSuspensionStatus ?? "inactive", preSuspensionStatus: null, suspensionReason: null, updatedAt: new Date() }).where(eq(profiles.id, profile.id));
					break;
				case "disable_service":
				case "enable_service": {
					if (!input.grantId) return { success: false as const };
					const [grant] = await tx.select().from(grants).where(and(eq(grants.id, input.grantId), eq(grants.technicianId, profile.id))).for("update");
					const enabled = input.action === "enable_service";
					if (!grant || grant.isEnabled === enabled) return { success: false as const };
					await tx.update(grants).set({ isEnabled: enabled, disabledReason: enabled ? null : reason }).where(eq(grants.id, grant.id));
					break;
				}
				default:
					return { success: false as const };
			}
		}
		await tx.insert(events).values({ technicianId: profile.id, actorId, action: input.action, grantId: input.action === "disable_service" || input.action === "enable_service" ? input.grantId : null, reason });
		return { success: true as const };
	});
}

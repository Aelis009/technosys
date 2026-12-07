import { and, eq } from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { technicianProfiles as p, serviceCategories as c, technicianServiceCategories as grants, technicianServiceRequests as r } from "../../../db/schema.ts";
import type { z } from "zod";
import type { decisionSchema } from "./service-requests.ts";

type Database = Omit<typeof appDb, "$client">;

export async function submitServiceRequestForOwner(database: Database, ownerId: string, categoryId: string) {
	return database.transaction(async (tx) => {
		const [profile] = await tx.select().from(p).where(eq(p.userId, ownerId)).for("update");
		if (!profile || profile.archivedAt || profile.verificationStatus !== "approved" || profile.activeStatus !== "active") return { success: false as const };
		const [category] = await tx.select().from(c).where(eq(c.id, categoryId)).for("update");
		if (!category?.isActive) return { success: false as const };
		const [grant] = await tx.select({ id: grants.id }).from(grants).where(and(eq(grants.technicianId, profile.id), eq(grants.categoryId, category.id)));
		if (grant) return { success: false as const };
		const inserted = await tx.insert(r).values({ technicianId: profile.id, categoryId: category.id }).onConflictDoNothing().returning({ id: r.id });
		return { success: inserted.length > 0 };
	});
}

export async function decideServiceRequest(database: Database, reviewerId: string, data: z.infer<typeof decisionSchema>) {
	return database.transaction(async (tx) => {
		const [profile] = await tx.select().from(p).where(eq(p.id, data.technicianId)).for("update");
		if (!profile || profile.archivedAt || profile.verificationStatus !== "approved" || profile.activeStatus !== "active") return { success: false as const };
		const [request] = await tx.select().from(r).where(and(eq(r.id, data.requestId), eq(r.technicianId, profile.id), eq(r.status, "pending"))).for("update");
		if (!request) return { success: false as const };
		if (data.decision === "approved") {
			const [category] = await tx.select().from(c).where(eq(c.id, request.categoryId)).for("update");
			if (!category?.isActive) return { success: false as const };
			const inserted = await tx.insert(grants).values({ technicianId: profile.id, categoryId: request.categoryId }).onConflictDoNothing().returning({ id: grants.id });
			if (!inserted.length) return { success: false as const };
		}
		await tx.update(r).set({ status: data.decision, rejectionReason: data.decision === "rejected" ? data.reason : null, reviewedBy: reviewerId, reviewedAt: new Date() }).where(and(eq(r.id, request.id), eq(r.technicianId, profile.id), eq(r.status, "pending")));
		return { success: true as const };
	});
}

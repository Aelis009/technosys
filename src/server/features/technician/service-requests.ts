import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

export const requestSchema = z.object({ categoryId: z.string().uuid() }).strict();
export const decisionSchema = z.object({
	technicianId: z.string().uuid(),
	requestId: z.string().uuid(),
	decision: z.enum(["approved", "rejected"]),
	reason: z.string().trim().max(1000),
}).strict().refine((v) => v.decision !== "rejected" || !!v.reason, { message: "A rejection reason is required." });

async function privateResponse() {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
}

export const getOwnServiceRequests = createServerFn({ method: "GET" }).handler(async () => {
	await privateResponse();
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("technician");
	const { db } = await import("../../../db/index.ts");
	const { technicianServiceRequests: r, serviceCategories: c, technicianServiceCategories: grants, technicianProfiles: p } = await import("../../../db/schema.ts");
	const [profile] = await db.select().from(p).where(eq(p.userId, user.id)).limit(1);
	if (!profile) throw new AuthorizationError();
	const [history, categories, assigned] = await Promise.all([
		db.select({ id: r.id, name: c.name, status: r.status, reason: r.rejectionReason, createdAt: r.createdAt, reviewedAt: r.reviewedAt }).from(r).innerJoin(c, eq(c.id, r.categoryId)).where(eq(r.technicianId, profile.id)).orderBy(desc(r.createdAt)),
		db.select({ id: c.id, name: c.name }).from(c).where(eq(c.isActive, true)).orderBy(c.name),
		db.select({ id: c.id, name: c.name, isEnabled: grants.isEnabled, disabledReason: grants.disabledReason }).from(grants).innerJoin(c, eq(c.id, grants.categoryId)).where(eq(grants.technicianId, profile.id)).orderBy(c.name),
	]);
	const pending = await db.select({ categoryId: r.categoryId }).from(r).where(and(eq(r.technicianId, profile.id), eq(r.status, "pending")));
	const unavailable = new Set([...assigned.map((x) => x.id), ...pending.map((x) => x.categoryId)]);
	return { history, assigned: profile.verificationStatus === "approved" ? assigned : [], eligible: !profile.archivedAt && profile.verificationStatus === "approved" && profile.activeStatus === "active", available: categories.filter((c) => !unavailable.has(c.id)) };
});

export const submitServiceRequest = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => requestSchema.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		const user = await requireRole("technician");
		const { db } = await import("../../../db/index.ts");
		const { submitServiceRequestForOwner } = await import("./service-requests.server.ts");
		return submitServiceRequestForOwner(db, user.id, data.categoryId);
	});

export const getAdminServiceRequests = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.object({ status: z.enum(["all", "pending", "approved", "rejected"]).catch("pending") }).parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { technicianServiceRequests: r, serviceCategories: c, technicianProfiles: p, users } = await import("../../../db/schema.ts");
		const [rows, counts] = await Promise.all([
			db.select({ id: r.id, technicianId: r.technicianId, technician: users.name, category: c.name, status: r.status, createdAt: r.createdAt }).from(r).innerJoin(c, eq(c.id, r.categoryId)).innerJoin(p, eq(p.id, r.technicianId)).innerJoin(users, eq(users.id, p.userId)).where(data.status === "all" ? undefined : eq(r.status, data.status)).orderBy(desc(r.createdAt)),
			db.select({ total: sql<number>`count(*)::int` }).from(r).where(eq(r.status, "pending")),
		]);
		return { rows, pending: counts[0]?.total ?? 0 };
	});

export const getTechnicianServiceHistory = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.string().uuid().parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { technicianServiceRequests: r, serviceCategories: c } = await import("../../../db/schema.ts");
		return db.select({ id: r.id, name: c.name, status: r.status, reason: r.rejectionReason, createdAt: r.createdAt, reviewedAt: r.reviewedAt, reviewedBy: r.reviewedBy }).from(r).innerJoin(c, eq(c.id, r.categoryId)).where(eq(r.technicianId, data)).orderBy(desc(r.createdAt));
	});

export const reviewServiceRequest = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => decisionSchema.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		const reviewer = await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { decideServiceRequest } = await import("./service-requests.server.ts");
		return decideServiceRequest(db, reviewer.id, data);
	});

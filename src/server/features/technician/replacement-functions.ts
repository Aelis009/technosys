import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { bankReplacementSchema, replacementReviewSchema } from "./replacementModel.ts";

export const requestBankChange = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => bankReplacementSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireTechnicianWritable } = await import("../../auth/guards.ts");
		const user = await requireTechnicianWritable();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { encryptAccountNumber } = await import("./auth.ts");
		const { requestBankReplacement } = await import("./replacement.server.ts");
		await requestBankReplacement(db, user.id, data, getServerEnv().OTP_SECRET, encryptAccountNumber);
		return { success: true as const };
	});

export const getOwnBankChanges = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("technician");
	const { db } = await import("../../../db/index.ts");
	const { technicianProfiles } = await import("../../../db/schema.ts");
	const { eq } = await import("drizzle-orm");
	const [profile] = await db.select({ id: technicianProfiles.id }).from(technicianProfiles).where(eq(technicianProfiles.userId, user.id)).limit(1);
	if (!profile) throw new AuthorizationError();
	const { readBankChanges } = await import("./profile-page.server.ts");
	return readBankChanges(profile.id);
});

export const getAdminBankChanges = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.string().uuid().parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { technicianProfileChangeRequests: changes } = await import("../../../db/schema.ts");
		const { and, desc, eq } = await import("drizzle-orm");
		return db.select({ id: changes.id, status: changes.status, holder: changes.accountHolderName, lastFour: changes.accountLastFour,
			ifsc: changes.ifscCode, reason: changes.rejectionReason, createdAt: changes.createdAt, reviewedAt: changes.reviewedAt })
			.from(changes).where(and(eq(changes.technicianId, data), eq(changes.kind, "bank"))).orderBy(desc(changes.createdAt));
	});

export const reviewBankChange = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => replacementReviewSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		const reviewer = await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { reviewProfileReplacement } = await import("./replacement.server.ts");
		return { success: await reviewProfileReplacement(db, reviewer.id, data) };
	});

export const getOwnIdentityChanges = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("technician");
	const { db } = await import("../../../db/index.ts");
	const { technicianProfiles } = await import("../../../db/schema.ts");
	const { eq } = await import("drizzle-orm");
	const [profile] = await db.select({ id: technicianProfiles.id }).from(technicianProfiles).where(eq(technicianProfiles.userId, user.id)).limit(1);
	if (!profile) throw new AuthorizationError();
	const { readIdentityChanges } = await import("./profile-page.server.ts");
	return readIdentityChanges(profile.id);
});

export const getAdminIdentityChanges = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.string().uuid().parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { technicianProfileChangeRequests: changes } = await import("../../../db/schema.ts");
		const { and, desc, eq } = await import("drizzle-orm");
		return db.select({ id: changes.id, status: changes.status, isCurrent: changes.isCurrent, reason: changes.rejectionReason, createdAt: changes.createdAt, reviewedAt: changes.reviewedAt })
			.from(changes).where(and(eq(changes.technicianId, data), eq(changes.kind, "identity"))).orderBy(desc(changes.createdAt));
	});

export const reviewIdentityChange = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => replacementReviewSchema.parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		const reviewer = await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { reviewProfileReplacement } = await import("./replacement.server.ts");
		return { success: await reviewProfileReplacement(db, reviewer.id, data, "identity") };
	});

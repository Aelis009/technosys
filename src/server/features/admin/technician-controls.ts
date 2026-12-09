import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

const controlSchema = z.object({
	technicianId: z.string().uuid(),
	action: z.enum(["disable_service", "enable_service", "suspend", "lift_suspension", "archive", "restore"]),
	grantId: z.string().uuid().optional(),
	reason: z.string().trim().max(1000).optional(),
}).strict().superRefine((data, ctx) => {
	if (["disable_service", "enable_service"].includes(data.action) !== !!data.grantId)
		ctx.addIssue({ code: "custom", message: "A service grant is required only for service actions." });
	if (["disable_service", "suspend", "archive"].includes(data.action) && !data.reason)
		ctx.addIssue({ code: "custom", message: "A reason is required." });
});

export const changeTechnicianControl = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator((raw: unknown) => controlSchema.parse(raw))
	.handler(async ({ data }) => {
		const { requireRole } = await import("../../auth/session.ts");
		const actor = await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const { applyTechnicianControl } = await import("./technician-controls.server.ts");
		return applyTechnicianControl(db, actor.id, data);
	});

export const getTechnicianControlHistory = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.string().uuid().parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { db } = await import("../../../db/index.ts");
		const {
			technicianControlEvents: events, users, technicianServiceCategories: grants, serviceCategories: categories,
		} = await import("../../../db/schema.ts");
		const { eq, desc } = await import("drizzle-orm");
		return db.select({
			id: events.id, action: events.action, createdAt: events.createdAt, reason: events.reason,
			actorName: users.name, serviceName: categories.name,
		}).from(events)
			.innerJoin(users, eq(users.id, events.actorId))
			.leftJoin(grants, eq(grants.id, events.grantId))
			.leftJoin(categories, eq(categories.id, grants.categoryId))
			.where(eq(events.technicianId, data)).orderBy(desc(events.createdAt));
	});

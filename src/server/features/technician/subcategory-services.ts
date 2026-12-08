import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { saveSubcategoryServiceSchema } from "./subcategory-services-model.ts";

export const saveOwnSubcategoryService = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator(saveSubcategoryServiceSchema)
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireRole } = await import("../../auth/session.ts");
		const user = await requireRole("technician");
		const { db } = await import("../../../db/index.ts");
		const { saveTechnicianSubcategoryService } = await import("./subcategory-services.server.ts");
		return saveTechnicianSubcategoryService(db, user.id, data);
	});

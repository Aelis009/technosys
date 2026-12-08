import { z } from "zod";

export const saveSubcategoryServiceSchema = z.strictObject({
	subcategoryId: z.guid().toLowerCase(),
	isEnabled: z.boolean(),
});

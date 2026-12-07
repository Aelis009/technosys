import { z } from "zod";

export const bankReplacementSchema = z.object({
	accountHolderName: z.string().trim().min(2).max(150),
	accountNumber: z.string().trim().regex(/^\d{8,20}$/),
	ifscCode: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/),
	password: z.string().min(1).max(128),
}).strict();

export const replacementReviewSchema = z.object({
	id: z.string().uuid(),
	decision: z.enum(["approved", "rejected"]),
	reason: z.string().trim().max(1000),
}).strict().refine((value) => value.decision !== "rejected" || value.reason.length > 0, {
	message: "A rejection reason is required.", path: ["reason"],
});

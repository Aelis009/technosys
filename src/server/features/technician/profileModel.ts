import { z } from "zod";

export const technicianBasicDetailsSchema = z.object({
	name: z.string().trim().min(2).max(100),
	gender: z.enum(["", "male", "female", "other"]),
	dateOfBirth: z.union([z.literal(""), z.string().date()]).refine(
		(value) => !value || value <= new Date().toISOString().slice(0, 10),
		"Date of birth cannot be in the future.",
	),
	addressLine: z.string().trim().min(1).max(550),
	area: z.string().trim().min(1).max(150),
	city: z.string().trim().min(1).max(100),
	state: z.string().trim().min(1).max(100),
	pincode: z.string().trim().regex(/^[1-9]\d{5}$/),
	pin: z.object({
		lat: z.number().min(-90).max(90),
		lon: z.number().min(-180).max(180),
	}).strict().nullable().optional(),
}).strict();

import { z } from "zod";

export const technicianEmail = z.string().trim().email().max(255).toLowerCase();
export const technicianMobile = z.string().trim().regex(/^(?:\+91)?[6-9]\d{9}$/)
	.transform((value) => value.replace(/^\+91/, ""));
export const contactRequestSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("email"), target: technicianEmail, password: z.string().min(1).max(128) }).strict(),
	z.object({ kind: z.literal("mobile"), target: technicianMobile }).strict(),
]);
export const contactVerifySchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("email"), target: technicianEmail, code: z.string().regex(/^\d{6}$/) }).strict(),
	z.object({ kind: z.literal("mobile"), target: technicianMobile, code: z.string().regex(/^\d{6}$/) }).strict(),
]);

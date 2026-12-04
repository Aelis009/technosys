import { z } from "zod";

export const invoiceEmail = z.string().trim().toLowerCase().max(255).email();
export const requestInvoiceEmailSchema = z.object({ email: invoiceEmail }).strict();
export const verifyInvoiceEmailSchema = requestInvoiceEmailSchema.extend({
	code: z.string().regex(/^\d{6}$/),
}).strict();

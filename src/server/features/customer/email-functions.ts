import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { requestInvoiceEmailSchema, verifyInvoiceEmailSchema } from "./email-model.ts";

async function customer() {
	const { requireAuthenticatedUser, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireAuthenticatedUser();
	if (!user.roles.includes("customer") || user.roles.includes("admin") || user.roles.includes("technician")) throw new AuthorizationError();
	return user;
}
export const requestInvoiceEmail = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((input: unknown) => requestInvoiceEmailSchema.parse(input))
	.handler(async ({ data }) => {
		const user = await customer();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { invoiceEmailSender, requestInvoiceEmailChallenge } = await import("./email.server.ts");
		await requestInvoiceEmailChallenge(db, user.id, data.email, getServerEnv().OTP_SECRET, invoiceEmailSender());
		return { success: true };
	});
export const verifyInvoiceEmail = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((input: unknown) => verifyInvoiceEmailSchema.parse(input))
	.handler(async ({ data }) => {
		const user = await customer();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { verifyInvoiceEmailChallenge } = await import("./email.server.ts");
		await verifyInvoiceEmailChallenge(db, user.id, data.email, data.code, getServerEnv().OTP_SECRET);
		return { success: true };
	});

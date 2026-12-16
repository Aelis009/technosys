import { and, asc, eq, isNull, lt, lte, sql } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import { bookingInvoices as invoices } from "../../../db/schema.ts";
import { serviceEmailSender } from "../../email.server.ts";
import { brandedEmail } from "../../email-templates.ts";
import { getServerEnv } from "../../env.ts";
import { createBookingInvoicePdf } from "./booking-invoice-pdf.server.ts";

type Database = Pick<typeof db, "select" | "update">;
type Invoice = typeof invoices.$inferSelect;
const minute = 60_000;
const maxAttempts = 8;
const issueYear = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Kolkata" });

function due(now: Date) {
	return and(isNull(invoices.sentAt), lt(invoices.attempts, maxAttempts), lte(invoices.nextAttemptAt, now));
}

async function sendBookingInvoice(invoice: Invoice) {
	const env = getServerEnv();
	const number = `TS-${issueYear.format(invoice.issuedAt)}-${String(invoice.number).padStart(6, "0")}`;
	const content = await createBookingInvoicePdf({ ...invoice, number, testMode: true }, {
		name: env.INVOICE_BUSINESS_NAME?.trim() || "Technosys",
		address: env.INVOICE_BUSINESS_ADDRESS?.trim(),
		email: env.INVOICE_SUPPORT_EMAIL?.trim(),
		phone: env.INVOICE_SUPPORT_PHONE?.trim(),
	});
	const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(invoice.amountPaise / 100);
	const { text, html } = brandedEmail({
		label: "Service completed",
		title: "Your service invoice is ready",
		intro: "Thank you for booking with Technosys. Your service is complete, and your PDF invoice is attached.",
		tone: "green",
		details: [
			{ label: "Invoice number", value: number },
			{ label: "Service", value: invoice.serviceName },
			{ label: "Service Charge paid (Test Mode)", value: amount },
		],
		note: "Keep the attached PDF for your records. This invoice covers the Service Charge paid through Technosys.",
	});
	await serviceEmailSender()(
		invoice.recipientEmail,
		`Technosys invoice ${number}`,
		text,
		{
			html,
			messageId: `<booking-invoice.${invoice.requestId}@technosys.local>`,
			attachments: [{ filename: `${number}.pdf`, content, contentType: "application/pdf" }],
		},
	);
}

export async function deliverBookingInvoice(
	database: Database,
	requestId: string,
	send = sendBookingInvoice,
	clock = () => new Date(),
) {
	const now = clock();
	const [invoice] = await database.update(invoices).set({
		attempts: sql`${invoices.attempts} + 1`,
		nextAttemptAt: new Date(now.getTime() + 5 * minute),
	}).where(and(eq(invoices.requestId, requestId), due(now))).returning();
	if (!invoice) return "skipped";

	const claim = and(eq(invoices.requestId, requestId), eq(invoices.attempts, invoice.attempts), isNull(invoices.sentAt));
	try {
		await send(invoice);
	} catch {
		const retryDelay = Math.min(60, 2 ** invoice.attempts) * minute;
		await database.update(invoices).set({ nextAttemptAt: new Date(clock().getTime() + retryDelay) }).where(claim);
		return "failed";
	}
	await database.update(invoices).set({ sentAt: clock() }).where(claim);
	return "sent";
}

export async function reconcileBookingInvoices(database: Database, clock = () => new Date()) {
	const ready = await database.select({ requestId: invoices.requestId }).from(invoices)
		.where(due(clock())).orderBy(asc(invoices.nextAttemptAt), asc(invoices.number)).limit(10);
	let sent = 0;
	let failed = 0;
	for (const { requestId } of ready) {
		const status = await deliverBookingInvoice(database, requestId, sendBookingInvoice, clock);
		if (status === "sent") sent++;
		if (status === "failed") failed++;
	}
	return { sent, failed };
}

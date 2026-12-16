import { closeDb, db } from "../../../db/index.ts";
import { reconcileTechnicianEmails } from "../technician/technician-email.server.ts";
import { reconcileBookingInvoices } from "./booking-invoices.server.ts";
import { reconcileBookingPayments } from "./booking-payments.server.ts";
import { bookingRazorpay, getBookingRazorpayConfig } from "./booking-razorpay.server.ts";

try {
	const config = getBookingRazorpayConfig(true);
	if (!config) throw new Error("Razorpay Test Mode booking configuration is missing.");
	const { checked, errors } = await reconcileBookingPayments(db, bookingRazorpay(config));
	console.info(`Booking payment reconciliation: ${checked} due, ${errors} need retry or review.`);
	if (errors) process.exitCode = 1;
} catch {
	console.error("Booking payment reconciliation could not run. Check database and Razorpay Test Mode configuration.");
	process.exitCode = 1;
}

try {
	const { sent, failed } = await reconcileBookingInvoices(db);
	console.info(`Booking invoice delivery: ${sent} sent, ${failed} failed.`);
	if (failed) process.exitCode = 1;
} catch {
	console.error("Booking invoice delivery could not run. Check database and SMTP configuration.");
	process.exitCode = 1;
}

try {
	const { sent, failed } = await reconcileTechnicianEmails(db);
	console.info(`Technician email delivery: ${sent} sent, ${failed} failed.`);
	if (failed) process.exitCode = 1;
} catch {
	console.error("Technician email delivery could not run. Check database and SMTP configuration.");
	process.exitCode = 1;
} finally {
	await closeDb();
}

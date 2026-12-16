import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	bookingInvoices as invoices, bookingPayments as payments, bookingReservations as reservations, bookingVerificationCodes as codes,
	customerBookingRequests as requests, users,
} from "../../../db/schema.ts";
import type { EmailOptions } from "../../email.server.ts";
import { brandedEmail } from "../../email-templates.ts";
import { bookingSlotLabel } from "./customer-requests-model.ts";
import { verifiedBooking } from "./paid-booking.server.ts";
import {
	type sendVisitCodeInput, type verifyVisitCodeInput, type VisitStage,
	visitCodeMinutes, visitCodeResendSeconds,
} from "./booking-visit-model.ts";

type Database = Omit<typeof db, "$client">;
type Reader = Pick<Database, "select">;
type Mailer = (to: string, subject: string, text: string, options?: EmailOptions) => Promise<void>;
const maxAttempts = 5;
const earlyArrivalMinutes = 30;

function visitOpensAt(date: string, hour: number) {
	const start = Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00+05:30`);
	return start - earlyArrivalMinutes * 60_000;
}

function bookingForVisit(database: Reader, technicianId: string, requestId: string) {
	return database.select({
		arrivedAt: requests.arrivedAt, email: users.email, emailVerified: users.isEmailVerified,
		customerName: users.name, customerPhone: users.mobile,
		paymentId: payments.providerPaymentId, amountPaise: payments.amountPaise,
		service: requests.serviceName, date: reservations.slotDate, hour: reservations.slotHour,
		thread: reservations.chatThreadId,
	}).from(requests)
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.innerJoin(users, eq(users.id, requests.customerId))
		.where(and(eq(requests.id, requestId), eq(reservations.technicianId, technicianId), eq(requests.status, "confirmed"),
			eq(payments.status, "paid"), isNull(reservations.releasedAt), verifiedBooking()))
		.for("update", { of: [requests, reservations] });
}

function codeDigest(secret: string, issueId: string, thread: string, email: string, stage: VisitStage, code: string) {
	return createHmac("sha256", secret).update(JSON.stringify([issueId, thread, email, stage, code])).digest();
}

export async function sendVisitCode(
	database: Database, technicianId: string, input: z.infer<typeof sendVisitCodeInput>, secret: string, send: Mailer,
	clock = () => new Date(),
) {
	const issueId = randomUUID();
	const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
	const outcome = input.stage === "completion" ? input.outcome : null;
	const issue = await database.transaction(async (tx) => {
		const [booking] = await bookingForVisit(tx, technicianId, input.requestId);
		if (!booking) return { status: "closed" as const };
		const now = clock();
		if (now.getTime() < visitOpensAt(booking.date, booking.hour)) return { status: "too-early" as const };
		if ((input.stage === "arrival") === Boolean(booking.arrivedAt)) return { status: "closed" as const };
		if (!booking.emailVerified || !booking.email) return { status: "email-unavailable" as const };
		const key = and(eq(codes.requestId, input.requestId), eq(codes.stage, input.stage));
		const [previous] = await tx.select({
			createdAt: codes.createdAt, sentAt: codes.sentAt, outcome: codes.outcome, attempts: codes.attempts,
		}).from(codes).where(key);
		const retryAt = (previous?.createdAt.getTime() ?? 0) + visitCodeResendSeconds * 1000;
		if (previous && retryAt > now.getTime()) return {
			status: "cooldown" as const, retryAt,
			codeAvailable: Boolean(previous.sentAt) && previous.attempts < maxAttempts && previous.outcome === outcome,
		};
		const values = {
			issueId, outcome, attempts: 0, createdAt: now, sentAt: null,
			expiresAt: new Date(now.getTime() + visitCodeMinutes * 60_000),
			codeHash: codeDigest(secret, issueId, booking.thread, booking.email, input.stage, code).toString("hex"),
		};
		await tx.insert(codes).values({ requestId: input.requestId, stage: input.stage, ...values })
			.onConflictDoUpdate({ target: [codes.requestId, codes.stage], set: values });
		return { status: "issue" as const, email: booking.email, service: booking.service, date: booking.date, hour: booking.hour };
	});
	if (issue.status !== "issue") return issue;
	const message = {
		arrival: { title: "Your technician’s arrival code", intro: "Use this code to confirm your technician has arrived.", note: "Share it only with your assigned technician after they arrive.", tone: "blue" },
		completed: { title: "Confirm your service is complete", intro: "Use this code to close your booking as Service completed.", note: "Share it only with your assigned technician when you agree the work is complete.", tone: "green" },
		visit_only: { title: "Confirm a Visit only outcome", intro: "Use this code to close your booking as Visit only.", note: "Share it only with your assigned technician if you agree the visit ended without the service being completed.", tone: "violet" },
	} as const;
	const copy = message[outcome ?? "arrival"];
	const { text, html } = brandedEmail({
		...copy, label: "Booking verification",
		code: { value: code, minutes: visitCodeMinutes },
		details: [
			{ label: "Service", value: issue.service },
			{ label: "Scheduled visit", value: `${issue.date} · ${bookingSlotLabel(issue.hour)} IST` },
		],
	});
	try {
		await send(issue.email, `Technosys · ${copy.title}`, text, { html });
		const [sent] = await database.update(codes).set({ sentAt: clock() })
			.where(and(eq(codes.requestId, input.requestId), eq(codes.stage, input.stage), eq(codes.issueId, issueId)))
			.returning({ requestId: codes.requestId });
		return { status: sent ? "sent" as const : "closed" as const };
	} catch {
		return { status: "send-failed" as const };
	}
}

export async function verifyVisitCode(
	database: Database, technicianId: string, input: z.infer<typeof verifyVisitCodeInput>, secret: string, clock = () => new Date(),
) {
	return database.transaction(async (tx) => {
		const [booking] = await bookingForVisit(tx, technicianId, input.requestId);
		if (!booking) return "closed" as const;
		const now = clock();
		if (now.getTime() < visitOpensAt(booking.date, booking.hour)) return "too-early" as const;
		if ((input.stage === "arrival") === Boolean(booking.arrivedAt)) return "closed" as const;
		if (!booking.emailVerified || !booking.email) return "email-unavailable" as const;
		const key = and(eq(codes.requestId, input.requestId), eq(codes.stage, input.stage));
		const [challenge] = await tx.select().from(codes).where(key).for("update");
		if (!challenge?.sentAt || challenge.expiresAt <= now) return "expired" as const;
		if (input.stage === "completion" && challenge.outcome !== input.outcome) return "outcome-mismatch" as const;
		if (challenge.attempts >= maxAttempts) return "locked" as const;
		const actual = codeDigest(secret, challenge.issueId, booking.thread, booking.email, input.stage, input.code);
		const expected = Buffer.from(challenge.codeHash, "hex");
		if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
			await tx.update(codes).set({ attempts: challenge.attempts + 1 }).where(key);
			return challenge.attempts + 1 === maxAttempts ? "locked" as const : "incorrect" as const;
		}
		if (input.stage === "arrival") {
			await tx.update(requests).set({ arrivedAt: now }).where(eq(requests.id, input.requestId));
		} else {
			if (!challenge.outcome) return "expired" as const;
			if (challenge.outcome === "completed") {
				if (!booking.paymentId) return "closed" as const;
				await tx.insert(invoices).values({
					requestId: input.requestId, recipientEmail: booking.email, customerName: booking.customerName,
					customerPhone: booking.customerPhone, serviceName: booking.service, amountPaise: booking.amountPaise,
					providerPaymentId: booking.paymentId, issuedAt: now, nextAttemptAt: now,
				});
			}
			await tx.update(requests).set({ status: challenge.outcome, closedAt: now }).where(eq(requests.id, input.requestId));
		}
		await tx.delete(codes).where(key);
		return "verified" as const;
	});
}

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { createTransport } from "nodemailer";
import type { db as appDb } from "../../../db/index.ts";
import { otpVerifications, users } from "../../../db/schema.ts";
import { getServerEnv } from "../../env.ts";

type Database = Omit<typeof appDb, "$client">;
const purpose = "customer_invoice_email";
const expiryMs = 10 * 60_000;
const cooldownMs = 60_000;
const maxAttempts = 5;
function digest(secret: string, owner: string, email: string, code: string) {
	return createHmac("sha256", secret).update(JSON.stringify([purpose, owner, email, code])).digest("hex");
}
function equalHash(a: string, b: string) {
	const left = Buffer.from(a, "hex"), right = Buffer.from(b, "hex");
	return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}

export function invoiceEmailSender() {
	const env = getServerEnv();
	const port = Number(env.SMTP_PORT ?? "587");
	if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.EMAIL_FROM || !Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error("Email verification is currently unavailable.");
	const transport = createTransport({
		host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
		auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, dnsTimeout: 4000,
		connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 4000,
		disableFileAccess: true, disableUrlAccess: true,
	});
	return async (email: string, code: string) => {
		const result = await transport.sendMail({ from: env.EMAIL_FROM, to: email,
			subject: "Technosys invoice email verification",
			text: `Your Technosys email verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.` });
		if (!result.accepted.length) throw new Error("Email was not accepted.");
	};
}

export async function requestInvoiceEmailChallenge(database: Database, owner: string, email: string,
	secret: string, send: (email: string, code: string) => Promise<void>) {
	const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
	const id = await database.transaction(async (tx) => {
		const [user] = await tx.select({ id: users.id }).from(users)
			.where(and(eq(users.id, owner), eq(users.accountType, "customer"))).for("update");
		if (!user) throw new Error("Customer account not found.");
		const [latest] = await tx.select({ createdAt: otpVerifications.createdAt }).from(otpVerifications)
			.where(and(eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose)))
			.orderBy(desc(otpVerifications.createdAt)).limit(1);
		const now = new Date();
		if (latest && now.getTime() - latest.createdAt.getTime() < cooldownMs)
			throw new Error("Please wait before requesting another code.");
		await tx.update(otpVerifications).set({ expiresAt: now }).where(and(
			eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose), isNull(otpVerifications.verifiedAt)));
		const [row] = await tx.insert(otpVerifications).values({
			userId: owner, contactType: "email", contactValue: email, purpose,
			otpHash: "pending", createdAt: now, expiresAt: new Date(now.getTime() + expiryMs),
		}).returning({ id: otpVerifications.id });
		return row.id;
	});
	try {
		await send(email, code);
		await database.update(otpVerifications).set({ otpHash: digest(secret, owner, email, code) })
			.where(and(eq(otpVerifications.id, id), eq(otpVerifications.otpHash, "pending")));
	} catch {
		throw new Error("Could not send the verification email. Please try again later.");
	}
}

export async function verifyInvoiceEmailChallenge(database: Database, owner: string, email: string, code: string, secret: string) {
	try {
		const outcome = await database.transaction(async (tx) => {
			const [user] = await tx.select({ id: users.id }).from(users)
				.where(and(eq(users.id, owner), eq(users.accountType, "customer"))).for("update");
			if (!user) return "Customer account not found.";
			const [challenge] = await tx.select().from(otpVerifications).where(and(
				eq(otpVerifications.userId, owner), eq(otpVerifications.contactType, "email"),
				eq(otpVerifications.purpose, purpose),
			)).orderBy(desc(otpVerifications.createdAt)).limit(1).for("update");
			const now = new Date();
			if (!challenge || challenge.contactValue !== email || challenge.verifiedAt || challenge.expiresAt <= now || challenge.otpHash === "pending")
				return "No valid verification code found. Please request a new code.";
			if (challenge.attempts >= maxAttempts) return "Too many attempts. Please request a new code.";
			if (!equalHash(challenge.otpHash, digest(secret, owner, email, code))) {
				await tx.update(otpVerifications).set({ attempts: challenge.attempts + 1 }).where(eq(otpVerifications.id, challenge.id));
				return "Incorrect verification code.";
			}
			const [conflict] = await tx.select({ id: users.id }).from(users).where(and(
				ne(users.id, owner), sql`lower(trim(${users.email})) = ${email}`)).limit(1);
			if (conflict) return "This email is already in use.";
			await tx.update(users).set({ email, isEmailVerified: true, updatedAt: now }).where(eq(users.id, owner));
			await tx.update(otpVerifications).set({ verifiedAt: now }).where(eq(otpVerifications.id, challenge.id));
			return null;
		});
		if (outcome) throw new Error(outcome);
	} catch (error) {
		if ((error as { cause?: { code?: string } }).cause?.code === "23505")
			throw new Error("This email is already in use.");
		throw error;
	}
}

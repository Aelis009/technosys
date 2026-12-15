import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { loginAttempts, otpVerifications, technicianProfiles, users } from "../../../db/schema.ts";
import { writableTechnicianProfile } from "../../auth/guards.ts";
import { verifyPassword } from "../../auth/password.ts";

type Database = Omit<typeof appDb, "$client">;
type Kind = "email" | "mobile";
const purpose = (kind: Kind) => `technician_profile_${kind}`;
const ttl = 5 * 60_000;
const cooldown = 60_000;
const attempts = 5;
type Delivery = {
	send: (target: string, code: string) => Promise<string | null>;
	check: (target: string, code: string, reference: string) => Promise<boolean>;
};
function hash(secret: string, owner: string, kind: Kind, target: string, code: string, credential: string) {
	return createHmac("sha256", secret).update(JSON.stringify([purpose(kind), owner, target, code, credential])).digest("hex");
}
function same(a: string, b: string) {
	const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
	return x.length === 32 && y.length === 32 && timingSafeEqual(x, y);
}
async function lockOwner(tx: Parameters<Parameters<Database["transaction"]>[0]>[0], owner: string) {
	const [user] = await tx.select({
		id: users.id, passwordHash: users.passwordHash, email: users.email, mobile: users.mobile,
	}).from(users).innerJoin(technicianProfiles, eq(technicianProfiles.userId, users.id))
		.where(and(eq(users.id, owner), eq(users.accountType, "technician"), eq(users.isActive, true), writableTechnicianProfile)).for("update");
	return user;
}

export async function issueTechnicianContactChallenge(
	database: Database, owner: string, input: { kind: Kind; target: string; password?: string },
	secret: string, delivery: Delivery,
) {
	const code = randomInt(1_000_000).toString().padStart(6, "0");
	const result = await database.transaction(async (tx) => {
		const user = await lockOwner(tx, owner);
		if (!user) throw new Error("Account unavailable.");
		if (input.kind === "email") {
			// The owner row lock serializes checking and counting reauthentication attempts.
			const identifier = createHmac("sha256", secret).update(`technician-contact-reauth:${owner}`).digest("hex");
			const [failure] = await tx.select().from(loginAttempts).where(eq(loginAttempts.identifier, identifier)).limit(1);
			const now = new Date();
			if (failure?.blockedUntil && failure.blockedUntil > now) return { error: "Too many password attempts. Try again later." } as const;
			if (!user.passwordHash || !input.password || !(await verifyPassword(input.password, user.passwordHash))) {
				const count = failure && now.getTime() - failure.updatedAt.getTime() < 15 * 60_000 ? failure.attempts + 1 : 1;
				await tx.insert(loginAttempts).values({ identifier, attempts: count, blockedUntil: count >= 5 ? new Date(now.getTime() + 15 * 60_000) : null, updatedAt: now })
					.onConflictDoUpdate({ target: loginAttempts.identifier, set: { attempts: count, blockedUntil: count >= 5 ? new Date(now.getTime() + 15 * 60_000) : null, updatedAt: now } });
				return { error: "Current password is incorrect." } as const;
			}
			if (failure) await tx.update(loginAttempts).set({ attempts: 0, blockedUntil: null, updatedAt: now }).where(eq(loginAttempts.identifier, identifier));
		}
		if ((input.kind === "email" ? user.email : user.mobile) === input.target) throw new Error("This is already your current contact.");
		// Serialize across owners targeting the same normalized contact.
		const targetKey = createHmac("sha256", secret).update(`technician-contact-target:${input.kind}:${input.target}`).digest("hex");
		await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${targetKey}, 0))`);
		const targetRecent = await tx.select({ createdAt: otpVerifications.createdAt }).from(otpVerifications).where(and(
			eq(otpVerifications.purpose, purpose(input.kind)), eq(otpVerifications.contactValue, input.target),
			gt(otpVerifications.createdAt, new Date(Date.now() - 60 * 60_000)),
		)).orderBy(desc(otpVerifications.createdAt)).limit(5);
		if (targetRecent.length >= 5 || (targetRecent[0] && Date.now() - targetRecent[0].createdAt.getTime() < cooldown))
			return { error: "Please wait before requesting another code." } as const;
		const [latest] = await tx.select({ createdAt: otpVerifications.createdAt }).from(otpVerifications)
			.where(and(eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose(input.kind))))
			.orderBy(desc(otpVerifications.createdAt)).limit(1);
		const now = new Date();
		if (latest && now.getTime() - latest.createdAt.getTime() < cooldown) throw new Error("Please wait before requesting another code.");
		await tx.update(otpVerifications).set({ expiresAt: now }).where(and(
			eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose(input.kind)), isNull(otpVerifications.verifiedAt),
		));
		const [row] = await tx.insert(otpVerifications).values({
			userId: owner, contactType: input.kind, contactValue: input.target, purpose: purpose(input.kind),
			otpHash: "pending", createdAt: now, expiresAt: new Date(now.getTime() + ttl),
		}).returning({ id: otpVerifications.id });
		return { id: row.id, credential: input.kind === "email" ? user.passwordHash! : "" } as const;
	});
	if ("error" in result) throw new Error(result.error);
	try {
		const reference = await delivery.send(input.target, code);
		const stored = reference === null
			? `local:${hash(secret, owner, input.kind, input.target, code, result.credential)}`
			: `verify:${reference}`;
		await database.update(otpVerifications).set({ otpHash: stored }).where(and(
			eq(otpVerifications.id, result.id), eq(otpVerifications.otpHash, "pending"), isNull(otpVerifications.verifiedAt),
		));
	} catch {
		await database.update(otpVerifications).set({ expiresAt: new Date() }).where(eq(otpVerifications.id, result.id));
		throw new Error("Could not send the verification code.");
	}
}

export async function completeTechnicianContactChallenge(
	database: Database, owner: string, input: { kind: Kind; target: string; code: string },
	secret: string, delivery: Delivery,
) {
	try {
		const error = await database.transaction(async (tx) => {
			const user = await lockOwner(tx, owner);
			if (!user) return "Account unavailable.";
			const [row] = await tx.select().from(otpVerifications).where(and(
				eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose(input.kind)),
				eq(otpVerifications.contactType, input.kind),
			)).orderBy(desc(otpVerifications.createdAt)).limit(1).for("update");
			const now = new Date();
			if (!row || row.contactValue !== input.target || row.verifiedAt || row.expiresAt <= now || row.otpHash === "pending")
				return "No valid verification code found.";
			if (row.attempts >= attempts) return "Too many attempts.";
			let valid = false;
			if (row.otpHash.startsWith("local:")) valid = same(row.otpHash.slice(6), hash(secret, owner, input.kind, input.target, input.code, input.kind === "email" ? user.passwordHash ?? "" : ""));
			else if (input.kind === "mobile" && row.otpHash.startsWith("verify:")) valid = await delivery.check(input.target, input.code, row.otpHash.slice(7));
			if (!valid) {
				await tx.update(otpVerifications).set({ attempts: row.attempts + 1 }).where(eq(otpVerifications.id, row.id));
				return "Incorrect verification code.";
			}
			if (row.expiresAt <= new Date()) return "No valid verification code found.";
			const [conflict] = await tx.select({ id: users.id }).from(users).where(and(ne(users.id, owner),
				input.kind === "email" ? sql`lower(trim(${users.email})) = ${input.target}` : and(eq(users.mobile, input.target), eq(users.accountType, "technician")))).limit(1);
			if (conflict) return "This contact is already in use.";
			await tx.update(users).set(input.kind === "email"
				? { email: input.target, isEmailVerified: true, updatedAt: now }
				: { mobile: input.target, isMobileVerified: true, updatedAt: now }).where(eq(users.id, owner));
			await tx.update(otpVerifications).set({ verifiedAt: now, otpHash: "consumed" }).where(eq(otpVerifications.id, row.id));
			// Invalidate stale challenges of the same purpose without changing unrelated flows.
			await tx.update(otpVerifications).set({ expiresAt: now }).where(and(eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, purpose(input.kind)), isNull(otpVerifications.verifiedAt)));
			if (input.kind === "email") {
				await tx.update(otpVerifications).set({ expiresAt: now, otpHash: "consumed" }).where(and(eq(otpVerifications.userId, owner), eq(otpVerifications.purpose, "staff_password_reset")));
			}
			return null;
		});
		if (error) throw new Error(error);
	} catch (error) {
		let cause: unknown = error;
		for (let i = 0; i < 4 && cause && typeof cause === "object"; i++) {
			if ((cause as { code?: string }).code === "23505") throw new Error("This contact is already in use.");
			cause = (cause as { cause?: unknown }).cause;
		}
		throw error;
	}
}

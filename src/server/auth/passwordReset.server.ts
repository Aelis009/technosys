import {
	createHmac,
	randomBytes,
	randomInt,
	randomUUID,
	timingSafeEqual,
} from "node:crypto";
import {
	and,
	desc,
	eq,
	exists,
	gt,
	inArray,
	isNotNull,
	isNull,
	sql,
} from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
	otpVerifications,
	roles,
	sessions,
	technicianProfiles,
	userRoles,
	users,
} from "../../db/schema.ts";
import { getServerEnv } from "../env.ts";
import { hashPassword } from "./password.ts";
import { createResetEmailSender } from "./passwordResetEmail.server.ts";
import {
	type ResetTrace,
	resetTrace,
	smtpErrorFields,
} from "./passwordResetLog.server.ts";

const purpose = "staff_password_reset";
const lifetime = 10 * 60_000;
const proofLifetime = 5 * 60_000;
const cooldown = 60_000;
const hourlyLimit = 5;
const maxAttempts = 5;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function hmac(...parts: string[]) {
	return createHmac("sha256", getServerEnv().OTP_SECRET)
		.update(JSON.stringify([purpose, ...parts]))
		.digest();
}

function challenges(key: string) {
	return and(
		eq(otpVerifications.contactType, "email"),
		eq(otpVerifications.contactValue, key),
		eq(otpVerifications.purpose, purpose),
	);
}

function staffByEmail(tx: Transaction, email: string) {
	return tx
		.select({ id: users.id, email: users.email })
		.from(users)
		.where(
			and(
				eq(users.email, email),
				eq(users.isActive, true),
				inArray(users.accountType, ["admin", "technician"]),
				sql`(${users.accountType} <> 'technician' or not exists (select 1 from ${technicianProfiles} where ${technicianProfiles.userId} = ${users.id} and ${technicianProfiles.archivedAt} is not null))`,
				isNotNull(users.passwordHash),
				exists(
					tx
						.select({ id: userRoles.userId })
						.from(userRoles)
						.innerJoin(roles, eq(roles.id, userRoles.roleId))
						.where(
							and(
								eq(userRoles.userId, users.id),
								sql`${roles.name} = ${users.accountType}::text`,
							),
						),
				),
			),
		)
		.limit(1);
}

function lockChallenge(tx: Transaction, key: string) {
	return tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
	);
}

async function latestChallenge(tx: Transaction, key: string) {
	const [challenge] = await tx
		.select()
		.from(otpVerifications)
		.where(challenges(key))
		.orderBy(desc(otpVerifications.createdAt))
		.limit(1);
	return challenge;
}

function matchesHash(hash: string, expected: Buffer) {
	const stored = Buffer.from(hash, "hex");
	return stored.length === expected.length && timingSafeEqual(stored, expected);
}

export async function issueStaffPasswordReset(
	email: string,
	send?: (to: string, code: string) => Promise<void>,
	trace: ResetTrace = resetTrace("request"),
) {
	trace.event("request.started");
	const sendCode = send ?? createResetEmailSender(trace);
	const key = hmac("email", email).toString("hex");
	const id = randomUUID();
	const code = randomInt(1_000_000).toString().padStart(6, "0");
	const recipient = await db.transaction(async (tx) => {
		await lockChallenge(tx, key);
		const now = Date.now();
		const recent = await tx
			.select({ createdAt: otpVerifications.createdAt })
			.from(otpVerifications)
			.where(
				and(
					challenges(key),
					gt(otpVerifications.createdAt, new Date(now - 3_600_000)),
				),
			)
			.orderBy(desc(otpVerifications.createdAt))
			.limit(hourlyLimit);
		if (recent.length >= hourlyLimit) {
			trace.event("request.skipped", { reason: "hourly_limit" });
			return null;
		}
		if (recent[0] && now - recent[0].createdAt.getTime() < cooldown) {
			trace.event("request.skipped", { reason: "resend_cooldown" });
			return null;
		}
		const [user] = await staffByEmail(tx, email);
		if (!user?.email) {
			trace.event("request.skipped", { reason: "no_eligible_staff_account" });
			return null;
		}
		await tx.insert(otpVerifications).values({
			id,
			userId: user.id,
			contactType: "email",
			contactValue: key,
			purpose,
			otpHash: hmac("code", id, key, code).toString("hex"),
			createdAt: new Date(now),
			expiresAt: new Date(now + lifetime),
		});
		return user.email;
	});
	if (!recipient) return;
	trace.event("request.challenge_saved");
	try {
		await sendCode(recipient, code);
	} catch (error) {
		// The public response is identical even if the recipient doesn't exist.
		trace.event("smtp.send_failed", smtpErrorFields(error));
		await db
			.update(otpVerifications)
			.set({ expiresAt: new Date() })
			.where(
				and(eq(otpVerifications.id, id), isNull(otpVerifications.verifiedAt)),
			);
		trace.event("request.failed_challenge_expired");
	}
}

export async function verifyStaffResetCode({
	email,
	code,
}: {
	email: string;
	code: string;
}) {
	const key = hmac("email", email).toString("hex");
	return db.transaction(async (tx) => {
		await lockChallenge(tx, key);
		const challenge = await latestChallenge(tx, key);
		if (
			!challenge ||
			challenge.verifiedAt ||
			challenge.attempts >= maxAttempts ||
			challenge.expiresAt.getTime() <= Date.now()
		)
			return null;
		if (
			!matchesHash(challenge.otpHash, hmac("code", challenge.id, key, code))
		) {
			await tx
				.update(otpVerifications)
				.set({ attempts: challenge.attempts + 1 })
				.where(eq(otpVerifications.id, challenge.id));
			return null;
		}
		const [user] = await staffByEmail(tx, email);
		if (!user || user.id !== challenge.userId) return null;
		const now = new Date();
		if (challenge.expiresAt <= now) return null;
		const proof = randomBytes(32).toString("base64url");
		await tx
			.update(otpVerifications)
			.set({
				verifiedAt: now,
				expiresAt: new Date(now.getTime() + proofLifetime),
				otpHash: hmac("proof", challenge.id, key, proof).toString("hex"),
			})
			.where(eq(otpVerifications.id, challenge.id));
		return proof;
	});
}

export async function completeStaffPasswordReset({
	email,
	proof,
	password,
}: {
	email: string;
	proof: string;
	password: string;
}) {
	const key = hmac("email", email).toString("hex");
	return db.transaction(async (tx) => {
		await lockChallenge(tx, key);
		const challenge = await latestChallenge(tx, key);
		if (
			!challenge?.verifiedAt ||
			challenge.expiresAt.getTime() <= Date.now() ||
			!matchesHash(challenge.otpHash, hmac("proof", challenge.id, key, proof))
		)
			return false;
		const [user] = await staffByEmail(tx, email).for("update");
		if (!user || user.id !== challenge.userId) return false;
		// Serialize completion with archive, including a proof issued beforehand.
		const [profile] = await tx.select({ archivedAt: technicianProfiles.archivedAt })
			.from(technicianProfiles).where(eq(technicianProfiles.userId, user.id)).for("update");
		if (profile?.archivedAt) return false;
		const passwordHash = await hashPassword(password);
		const now = new Date();
		if (challenge.expiresAt <= now) return false;
		await tx
			.update(users)
			.set({ passwordHash, updatedAt: now })
			.where(eq(users.id, user.id));
		await tx
			.update(sessions)
			.set({ revokedAt: now })
			.where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));
		await tx
			.update(otpVerifications)
			.set({ expiresAt: now, otpHash: "consumed" })
			.where(eq(otpVerifications.id, challenge.id));
		return true;
	});
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, db } from "../../db/index.ts";
import {
	otpVerifications,
	roles,
	sessions,
	userRoles,
	users,
} from "../../db/schema.ts";
import { getServerEnv } from "../env.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import {
	completeStaffPasswordReset,
	issueStaffPasswordReset,
	verifyStaffResetCode,
} from "./passwordReset.server.ts";
import {
	smtpErrorFields,
	smtpResultFields,
} from "./passwordResetLog.server.ts";

test("SMTP diagnostics do not log raw replies or credentials", () => {
	assert.deepEqual(
		smtpResultFields(
			"250 2.0.0 queued as <opaque-f8a32a> recipient@example.test",
		),
		{ smtpStatus: 250, relayQueueId: "opaque-f8a32a" },
	);
	assert.deepEqual(
		smtpErrorFields({
			code: "EENVELOPE",
			command: "RCPT TO",
			responseCode: 550,
			response: "550 recipient@example.test",
			message: "hidden",
		}),
		{ code: "EENVELOPE", smtpCommand: "RCPT TO", smtpStatus: 550 },
	);
	assert.equal(
		smtpErrorFields({ command: "AUTH credential-value" }).smtpCommand,
		undefined,
	);
});

test("email reset is staff-only, limited, single-use, and revokes sessions", async (t) => {
	assert.equal(getServerEnv().NODE_ENV, "development");
	const ids: string[] = [];
	const challengeIds: string[] = [];
	t.after(async () => {
		try {
			if (challengeIds.length)
				await db
					.delete(otpVerifications)
					.where(inArray(otpVerifications.id, challengeIds));
			if (ids.length) await db.delete(users).where(inArray(users.id, ids));
		} finally {
			await closeDb();
		}
	});
	const passwordHash = await hashPassword("old-fixture-password");
	const roleIds = new Map(
		(await db.select().from(roles)).map((role) => [role.name, role.id]),
	);
	const sent = new Map<string, string>();
	const send = async (email: string, code: string) => {
		assert.match(code, /^[0-9]{6}$/);
		assert.equal(sent.has(email), false);
		sent.set(email, code);
	};
	await issueStaffPasswordReset(`${randomUUID()}@technosys.test`, send);
	assert.equal(sent.size, 0);

	for (const role of ["admin", "customer", "technician"] as const) {
		const email = `${randomUUID()}@technosys.test`;
		const [user] = await db
			.insert(users)
			.values({ email, passwordHash })
			.returning({ id: users.id });
		ids.push(user.id);
		const roleId = roleIds.get(role);
		assert.ok(roleId);
		await db.insert(userRoles).values({ userId: user.id, roleId });
		await issueStaffPasswordReset(email, send);
		const [challenge] = await db
			.select()
			.from(otpVerifications)
			.where(eq(otpVerifications.userId, user.id));
		if (challenge) challengeIds.push(challenge.id);
		if (role === "customer") {
			assert.equal(sent.has(email), false);
			assert.equal(challenge, undefined);
			continue;
		}
		let code = sent.get(email);
		assert.ok(code);
		assert.notEqual(challenge.otpHash, code);
		assert.notEqual(challenge.contactValue, email);
		await issueStaffPasswordReset(email, send);
		assert.equal(
			(
				await db
					.select()
					.from(otpVerifications)
					.where(eq(otpVerifications.userId, user.id))
			).length,
			1,
		);

		const password = "new-fixture-password";
		const wrongCode = code === "000000" ? "000001" : "000000";
		if (role === "technician") {
			for (let attempt = 0; attempt < 5; attempt++) {
				assert.equal(
					await verifyStaffResetCode({ email, code: wrongCode }),
					null,
				);
			}
			assert.equal(await verifyStaffResetCode({ email, code }), null);
			await db
				.update(otpVerifications)
				.set({ attempts: 0, expiresAt: new Date(0) })
				.where(eq(otpVerifications.id, challenge.id));
			assert.equal(await verifyStaffResetCode({ email, code }), null);
			await db
				.update(otpVerifications)
				.set({ createdAt: new Date(0) })
				.where(eq(otpVerifications.id, challenge.id));
			sent.delete(email);
			await issueStaffPasswordReset(email, send);
			code = sent.get(email);
			assert.ok(code);
			const newChallenges = await db
				.select({ id: otpVerifications.id })
				.from(otpVerifications)
				.where(eq(otpVerifications.userId, user.id));
			challengeIds.push(
				...newChallenges
					.map(({ id }) => id)
					.filter((id) => id !== challenge.id),
			);
		}
		await db.insert(sessions).values({
			userId: user.id,
			tokenHash: randomUUID(),
			expiresAt: new Date(Date.now() + 60_000),
		});
		assert.equal(
			await completeStaffPasswordReset({
				email,
				proof: code,
				password,
			}),
			false,
		);
		assert.equal(
			await verifyStaffResetCode({
				email,
				code: code === "000000" ? "000001" : "000000",
			}),
			null,
		);
		const proof = await verifyStaffResetCode({ email, code });
		assert.ok(proof);
		assert.equal(await verifyStaffResetCode({ email, code }), null);
		assert.equal(
			await completeStaffPasswordReset({
				email: `other-${email}`,
				proof,
				password,
			}),
			false,
		);
		const [beforeReset] = await db
			.select({ passwordHash: users.passwordHash })
			.from(users)
			.where(eq(users.id, user.id));
		assert.equal(beforeReset.passwordHash, passwordHash);
		const outcomes = await Promise.all([
			completeStaffPasswordReset({ email, proof, password }),
			completeStaffPasswordReset({ email, proof, password }),
		]);
		assert.deepEqual(outcomes.sort(), [false, true]);
		const [savedUser] = await db
			.select()
			.from(users)
			.where(eq(users.id, user.id));
		assert.ok(savedUser.passwordHash);
		assert.equal(await verifyPassword(password, savedUser.passwordHash), true);
		assert.equal(
			await verifyPassword("old-fixture-password", savedUser.passwordHash),
			false,
		);
		const [session] = await db
			.select()
			.from(sessions)
			.where(eq(sessions.userId, user.id));
		assert.ok(session.revokedAt);
	}
});

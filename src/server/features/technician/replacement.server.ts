import { createHmac } from "node:crypto";
import { and, eq, ne, isNull } from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { loginAttempts, technicianBankDetails, technicianProfileChangeRequests as changes, technicianProfiles, users } from "../../../db/schema.ts";
import { verifyPassword } from "../../auth/password.ts";
import type { z } from "zod";
import type { bankReplacementSchema, replacementReviewSchema } from "./replacementModel.ts";

type Database = Omit<typeof appDb, "$client">;

/** Stores an encrypted candidate; the current bank record is untouched until review. */
export async function requestBankReplacement(database: Database, ownerId: string,
	input: z.infer<typeof bankReplacementSchema>, secret: string, encrypt: (value: string) => string) {
	const outcome = await database.transaction(async (tx) => {
		const [owner] = await tx.select({ passwordHash: users.passwordHash, technicianId: technicianProfiles.id })
			.from(users).innerJoin(technicianProfiles, eq(technicianProfiles.userId, users.id))
			.where(and(eq(users.id, ownerId), eq(users.accountType, "technician"), eq(users.isActive, true), ne(technicianProfiles.activeStatus, "suspended"), isNull(technicianProfiles.archivedAt))).for("update");
		if (!owner) return "Account unavailable.";
		const key = createHmac("sha256", secret).update(`technician-bank-reauth:${ownerId}`).digest("hex");
		const [failure] = await tx.select().from(loginAttempts).where(eq(loginAttempts.identifier, key)).limit(1);
		const now = new Date();
		if (failure?.blockedUntil && failure.blockedUntil > now) return "Too many password attempts. Try again later.";
		if (!owner.passwordHash || !(await verifyPassword(input.password, owner.passwordHash))) {
			const count = failure && now.getTime() - failure.updatedAt.getTime() < 15 * 60_000 ? failure.attempts + 1 : 1;
			const blockedUntil = count >= 5 ? new Date(now.getTime() + 15 * 60_000) : null;
			await tx.insert(loginAttempts).values({ identifier: key, attempts: count, blockedUntil, updatedAt: now })
				.onConflictDoUpdate({ target: loginAttempts.identifier, set: { attempts: count, blockedUntil, updatedAt: now } });
			return "Current password is incorrect.";
		}
		if (failure) await tx.update(loginAttempts).set({ attempts: 0, blockedUntil: null, updatedAt: now }).where(eq(loginAttempts.identifier, key));
		const [pending] = await tx.select({ id: changes.id }).from(changes).where(and(eq(changes.technicianId, owner.technicianId), eq(changes.kind, "bank"), eq(changes.status, "pending"))).limit(1);
		if (pending) return "A bank change is already pending.";
		await tx.insert(changes).values({ technicianId: owner.technicianId, kind: "bank", accountHolderName: input.accountHolderName,
			accountNumberEncrypted: encrypt(input.accountNumber), accountLastFour: input.accountNumber.slice(-4), ifscCode: input.ifscCode });
		return null;
	});
	if (outcome) throw new Error(outcome);
}

/** Only the selected pending row can be reviewed; initial application status is never modified. */
export async function reviewProfileReplacement(database: Database, reviewerId: string, input: z.infer<typeof replacementReviewSchema>, expectedKind: "bank" | "identity" = "bank") {
	return database.transaction(async (tx) => {
		const [candidate] = await tx.select().from(changes).where(eq(changes.id, input.id)).for("update");
		if (!candidate || candidate.status !== "pending") return false;
		if (candidate.kind !== expectedKind) throw new Error("This replacement type cannot be reviewed here.");
		const now = new Date();
		if (candidate.kind === "bank" && input.decision === "approved") {
			if (!candidate.accountHolderName || !candidate.accountNumberEncrypted || !candidate.ifscCode) throw new Error("Bank replacement is invalid.");
			const [previous] = await tx.select().from(technicianBankDetails).where(eq(technicianBankDetails.technicianId, candidate.technicianId)).limit(1).for("update");
			if (previous) await tx.update(changes).set({
				previousAccountHolderName: previous.accountHolderName,
				previousAccountNumberEncrypted: previous.accountNumberEncrypted,
				previousIfscCode: previous.ifscCode,
			}).where(eq(changes.id, candidate.id));
			await tx.insert(technicianBankDetails).values({ technicianId: candidate.technicianId,
				accountHolderName: candidate.accountHolderName, accountNumberEncrypted: candidate.accountNumberEncrypted, ifscCode: candidate.ifscCode })
				.onConflictDoUpdate({ target: technicianBankDetails.technicianId, set: {
					accountHolderName: candidate.accountHolderName, accountNumberEncrypted: candidate.accountNumberEncrypted, ifscCode: candidate.ifscCode, updatedAt: now,
				} });
		}
		if (candidate.kind === "identity" && input.decision === "approved") {
			await tx.select({ id: technicianProfiles.id }).from(technicianProfiles).where(eq(technicianProfiles.id, candidate.technicianId)).for("update");
			await tx.update(changes).set({ isCurrent: false }).where(and(eq(changes.technicianId, candidate.technicianId), eq(changes.kind, "identity"), eq(changes.isCurrent, true)));
		}
		await tx.update(changes).set({ status: input.decision, isCurrent: candidate.kind === "identity" && input.decision === "approved", rejectionReason: input.decision === "rejected" ? input.reason : null,
			reviewedBy: reviewerId, reviewedAt: now, updatedAt: now }).where(and(eq(changes.id, candidate.id), eq(changes.status, "pending")));
		return true;
	});
}

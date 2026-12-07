import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import {
	roles,
	technicianProfiles,
	userRoles,
	users,
} from "../../db/schema.ts";
import { measure } from "../performance.server.ts";
import { canAccessTechnicianDashboard } from "./guards.ts";
import { effectiveRoles } from "./accountType.ts";
import {
	checkLoginBlock,
	clearLoginAttempts,
	recordFailedAttempt,
} from "./loginAttempts.ts";
import { verifyPassword } from "./password.ts";
import { AuthenticationError, createSession } from "./session.ts";

const loginSchema = z.object({
	email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
	password: z.string().min(1, "Password is required."),
});

export async function loginWithPassword(
	{ email, password }: z.infer<typeof loginSchema>,
	policy: "admin" | "technician" | "either",
) {
	await measure("staff.login-block", () => checkLoginBlock(email));
	const fail = async (): Promise<never> => {
		await recordFailedAttempt(email);
		throw new AuthenticationError("Invalid email or password.");
	};
	const [user] = await measure("staff.account", () =>
		db
			.select({
				id: users.id,
				passwordHash: users.passwordHash,
				isActive: users.isActive,
				accountType: users.accountType,
			})
			.from(users)
			.where(eq(users.email, email))
			.limit(1),
	);
	const passwordHash = user?.passwordHash;
	if (
		!passwordHash ||
		!(await measure("staff.scrypt", () =>
			verifyPassword(password, passwordHash),
		))
	)
		return fail();
	if (!user.isActive)
		throw new AuthenticationError(
			policy === "either"
				? "Invalid email or password."
				: "This account has been deactivated.",
		);
	const assigned = await measure("staff.roles", () =>
		db
			.select({ name: roles.name })
			.from(userRoles)
			.innerJoin(roles, eq(roles.id, userRoles.roleId))
			.where(eq(userRoles.userId, user.id)),
	);
	const effective = effectiveRoles(
		user.accountType,
		assigned.map((role) => role.name),
	);
	const hasAdmin = effective.includes("admin");
	const hasTechnician = effective.includes("technician");
	if (
		(policy === "admin" && !hasAdmin) ||
		(policy === "technician" && !hasTechnician) ||
		(policy === "either" && !hasAdmin && !hasTechnician)
	)
		return fail();
	if (policy === "admin" || (policy === "either" && hasAdmin)) {
		await measure("staff.clear-attempts", () => clearLoginAttempts(email));
		await measure("staff.create-session", () =>
			createSession(user.id, passwordHash),
		);
		return { role: "admin" as const };
	}
	const [profile] = await measure("staff.technician-profile", () =>
		db
			.select({
				verificationStatus: technicianProfiles.verificationStatus,
				activeStatus: technicianProfiles.activeStatus,
				verificationReason: technicianProfiles.verificationReason,
				archivedAt: technicianProfiles.archivedAt,
			})
			.from(technicianProfiles)
			.where(eq(technicianProfiles.userId, user.id))
			.limit(1),
	);
	if (!profile || profile.archivedAt)
		throw new AuthenticationError(
			policy === "either"
				? "Invalid email or password."
				: "Technician profile not found. Please contact support.",
		);
	await measure("staff.clear-attempts", () => clearLoginAttempts(email));
	await measure("staff.create-session", () =>
		createSession(user.id, passwordHash),
	);
	return {
		role: "technician" as const,
		technicianStatus: profile,
		canAccessDashboard: canAccessTechnicianDashboard(profile),
	};
}

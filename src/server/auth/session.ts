import { createHash, randomBytes } from "node:crypto";
import {
	deleteCookie,
	getCookie,
	setCookie,
} from "@tanstack/react-start/server";
import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { db } from "../../db/index.ts";
import { roles, sessions, technicianProfiles, userRoles, users } from "../../db/schema.ts";
import { getServerEnv } from "../env.ts";
import { measure } from "../performance.server.ts";
import { assertSameOrigin } from "./csrf.ts";
import { effectiveRoles } from "./accountType.ts";

const sessionCookieName = "technosys_session";
const sessionLifetimeSeconds = 60 * 60 * 24 * 7;

export interface AuthenticatedUser {
	id: string;
	name: string | null;
	email: string | null;
	mobile: string | null;
	roles: string[];
}

export type AppRole = "admin" | "customer" | "technician";

export class AuthenticationError extends Error {
	readonly status = 401;

	constructor(message = "Authentication is required.") {
		super(message);
		this.name = "AuthenticationError";
	}
}

export class AuthorizationError extends Error {
	readonly status = 403;

	constructor() {
		super("You do not have permission to perform this action.");
		this.name = "AuthorizationError";
	}
}

function hashSessionToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

function getSessionCookieOptions() {
	return {
		httpOnly: true,
		path: "/",
		sameSite: "lax" as const,
		secure: getServerEnv().NODE_ENV === "production",
	};
}

function clearSessionCookie(): void {
	deleteCookie(sessionCookieName, getSessionCookieOptions());
}

export async function createSession(
	userId: string,
	expectedPasswordHash?: string,
): Promise<void> {
	assertSameOrigin();

	const token = randomBytes(32).toString("base64url");
	const tokenHash = hashSessionToken(token);
	const previousToken = getCookie(sessionCookieName);
	const now = new Date();
	const expiresAt = new Date(now.getTime() + sessionLifetimeSeconds * 1000);

	const insert = async (connection: Pick<typeof db, "execute">) => {
		// Staff login and password reset serialize on the user row. A login
		// that verified an old hash must not create a session after reset.
		const result = await connection.execute(sql`
			insert into ${sessions} ("user_id", "token_hash", "expires_at")
			select ${users.id}, ${tokenHash}, ${expiresAt.toISOString()}::timestamptz
			from ${users}
			where ${users.id} = ${userId} and ${users.isActive}
			${expectedPasswordHash === undefined ? sql`` : sql`and ${users.passwordHash} = ${expectedPasswordHash} for update`}
			returning 1
		`);
		if (!result.rows.length) {
			throw new AuthenticationError("This account is not active.");
		}
	};

	await db.transaction(async (transaction) => {
			// Serialize technician login with archive; a session cannot be created
			// after the archive transaction has revoked existing sessions.
			// Lock the user first, matching password reset and profile mutations.
			await transaction.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
			const [profile] = await transaction.select({ archivedAt: technicianProfiles.archivedAt })
				.from(technicianProfiles).where(eq(technicianProfiles.userId, userId)).for("update");
			if (profile?.archivedAt) throw new AuthenticationError("This account is not active.");
			await insert(transaction);
			if (previousToken && /^[A-Za-z0-9_-]{43}$/.test(previousToken)) {
			await transaction
				.update(sessions)
				.set({ revokedAt: now })
				.where(
					and(
						eq(sessions.tokenHash, hashSessionToken(previousToken)),
						isNull(sessions.revokedAt),
					),
				);
			}
		});

	setCookie(sessionCookieName, token, {
		...getSessionCookieOptions(),
		maxAge: sessionLifetimeSeconds,
	});
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
	const token = getCookie(sessionCookieName);
	if (!token) return null;

	if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
		clearSessionCookie();
		return null;
	}

	const now = new Date();
	const rows = await measure("session.lookup", () =>
		db
			.select({
				sessionId: sessions.id,
				id: users.id,
				name: users.name,
				email: users.email,
				mobile: users.mobile,
				accountType: users.accountType,
				isActive: users.isActive,
				archivedAt: technicianProfiles.archivedAt,
				role: roles.name,
			})
			.from(sessions)
			.innerJoin(users, eq(users.id, sessions.userId))
			.leftJoin(technicianProfiles, eq(technicianProfiles.userId, users.id))
			.leftJoin(userRoles, eq(userRoles.userId, users.id))
			.leftJoin(roles, eq(roles.id, userRoles.roleId))
			.where(
				and(
					eq(sessions.tokenHash, hashSessionToken(token)),
					isNull(sessions.revokedAt),
					gt(sessions.expiresAt, now),
				),
			),
	);
	const [user] = rows;

	if (!user) {
		clearSessionCookie();
		return null;
	}

	if (!user.isActive || (user.accountType === "technician" && user.archivedAt)) {
		await db
			.update(sessions)
			.set({ revokedAt: now })
			.where(and(eq(sessions.id, user.sessionId), isNull(sessions.revokedAt)));
		clearSessionCookie();
		return null;
	}

	return {
		id: user.id,
		name: user.name,
		email: user.email,
		mobile: user.mobile,
		roles: effectiveRoles(
			user.accountType,
			rows.map(({ role }) => role),
		),
	};
}

export async function requireAuthenticatedUser(): Promise<AuthenticatedUser> {
	const user = await getCurrentUser();
	if (!user) throw new AuthenticationError();
	return user;
}

export async function requireRole(role: AppRole): Promise<AuthenticatedUser> {
	const user = await requireAuthenticatedUser();
	if (!user.roles.includes(role)) throw new AuthorizationError();
	return user;
}

export async function revokeCurrentSession(): Promise<void> {
	assertSameOrigin();

	const token = getCookie(sessionCookieName);
	if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
		await db
			.update(sessions)
			.set({ revokedAt: new Date() })
			.where(
				and(
					eq(sessions.tokenHash, hashSessionToken(token)),
					isNull(sessions.revokedAt),
				),
			);
	}

	clearSessionCookie();
}

import { createHash, randomBytes } from "node:crypto";
import {
	deleteCookie,
	getCookie,
	setCookie,
} from "@tanstack/react-start/server";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";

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

export type SessionState =
	| { status: "guest"; replacedAccount?: AppRole }
	| { status: "authenticated"; user: AuthenticatedUser };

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
	const previousHash = previousToken && /^[A-Za-z0-9_-]{43}$/.test(previousToken)
		? hashSessionToken(previousToken)
		: undefined;

	await db.transaction(async (tx) => {
		// A browser switching accounts can hold a cookie for a different user.
		// Lock both users in the same order before changing either user's sessions.
		const owners = previousHash
			? or(eq(users.id, userId), inArray(users.id, tx.select({ id: sessions.userId })
				.from(sessions).where(and(eq(sessions.tokenHash, previousHash), isNull(sessions.revokedAt)))))
			: eq(users.id, userId);
		const locked = await tx.select({
			id: users.id,
			isActive: users.isActive,
			passwordHash: users.passwordHash,
		}).from(users).where(owners).orderBy(users.id).for("update");
		const user = locked.find(({ id }) => id === userId);
		if (!user?.isActive || (expectedPasswordHash !== undefined && user.passwordHash !== expectedPasswordHash)) {
			throw new AuthenticationError("This account is not active.");
		}
		const [profile] = await tx.select({ archivedAt: technicianProfiles.archivedAt })
			.from(technicianProfiles).where(eq(technicianProfiles.userId, userId)).for("update");
		if (profile?.archivedAt) throw new AuthenticationError("This account is not active.");

		const now = new Date();
		await tx.update(sessions)
			.set({ revokedAt: now, replacedByLogin: sql`${sessions.expiresAt} > ${now.toISOString()}::timestamptz` })
			.where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));

		if (previousHash) {
			await tx
				.update(sessions)
				.set({ revokedAt: now })
				.where(and(eq(sessions.tokenHash, previousHash), isNull(sessions.revokedAt)));
		}
		await tx.insert(sessions).values({
			userId,
			tokenHash,
			expiresAt: new Date(now.getTime() + sessionLifetimeSeconds * 1000),
		});
	});

	setCookie(sessionCookieName, token, {
		...getSessionCookieOptions(),
		maxAge: sessionLifetimeSeconds,
	});
}

export function readSession(): Promise<SessionState> {
	return readSessionToken(getCookie(sessionCookieName), clearSessionCookie);
}

export async function readSessionToken(token: string | undefined, clearCookie = () => {}): Promise<SessionState> {
	if (!token) return { status: "guest" };

	if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
		clearCookie();
		return { status: "guest" };
	}

	const now = new Date();
	const rows = await measure("session.lookup", () =>
		db
			.select({
				sessionId: sessions.id,
				revokedAt: sessions.revokedAt,
				replacedByLogin: sessions.replacedByLogin,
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
					gt(sessions.expiresAt, now),
				),
			),
	);
	const [user] = rows;

	// Keep the revoked cookie inert until it expires or is replaced at sign-in.
	// A concurrent API call must not clear the reason before the UI can read it.
	if (user?.revokedAt && user.replacedByLogin) {
		return { status: "guest", replacedAccount: user.accountType };
	}
	if (!user || user.revokedAt) {
		clearCookie();
		return { status: "guest" };
	}

	if (!user.isActive || (user.accountType === "technician" && user.archivedAt)) {
		await db
			.update(sessions)
			.set({ revokedAt: now })
			.where(and(eq(sessions.id, user.sessionId), isNull(sessions.revokedAt)));
		clearCookie();
		return { status: "guest" };
	}

	return {
		status: "authenticated",
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			mobile: user.mobile,
			roles: effectiveRoles(user.accountType, rows.map(({ role }) => role)),
		},
	};
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
	const session = await readSession();
	return session.status === "authenticated" ? session.user : null;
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

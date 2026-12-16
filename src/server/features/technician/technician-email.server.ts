import { and, asc, eq, isNull, lt, lte, sql } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import { technicianEmails as emails, technicianProfiles, users } from "../../../db/schema.ts";
import { brandedEmail } from "../../email-templates.ts";
import { serviceEmailSender } from "../../email.server.ts";
import { getServerEnv } from "../../env.ts";

type Database = Pick<typeof db, "select" | "update">;
type EmailKind = typeof emails.$inferSelect.kind;
const minute = 60_000;
const maxAttempts = 8;

const messages = {
	welcome: {
		label: "Application received",
		title: "Welcome to Technosys",
		intro: "We’ve received your technician application. Our admin team reviews it before booking requests become available.",
		tone: "blue",
		note: "Sign in to track your verification status. We’ll send another email when your application is approved.",
		actionLabel: "Check verification status",
		path: "/technician/status",
	},
	approved: {
		label: "Verification approved",
		title: "You’re approved to take jobs",
		intro: "Your technician verification has been approved. You can now set up your workspace and start receiving eligible booking requests.",
		tone: "green",
		note: "Enable the services you offer and set your availability. You choose which booking requests to accept.",
		actionLabel: "Open technician dashboard",
		path: "/technician/dashboard",
	},
} as const;

export function technicianEmailMessage(kind: EmailKind, name: string | null, siteUrl?: string) {
	const { actionLabel, path, ...copy } = messages[kind];
	return brandedEmail({
		...copy,
		intro: `${name ? `Hi ${name}!` : "Hello!"} ${copy.intro}`,
		action: siteUrl ? { label: actionLabel, url: new URL(path, siteUrl).href } : undefined,
	});
}

function due(now: Date) {
	return and(isNull(emails.sentAt), lt(emails.attempts, maxAttempts), lte(emails.nextAttemptAt, now));
}

export async function deliverTechnicianEmail(
	database: Database,
	technicianId: string,
	kind: EmailKind,
	send = (to: string, subject: string, text: string, html: string) =>
		serviceEmailSender()(to, subject, text, {
			html, messageId: `<technician-${kind}.${technicianId}@technosys.local>`,
		}),
	clock = () => new Date(),
) {
	const now = clock();
	const key = and(eq(emails.technicianId, technicianId), eq(emails.kind, kind));
	const [message] = await database.update(emails).set({
		attempts: sql`${emails.attempts} + 1`,
		nextAttemptAt: new Date(now.getTime() + 5 * minute),
	}).where(and(key, due(now))).returning({ attempts: emails.attempts });
	if (!message) return "skipped";

	const claim = and(key, eq(emails.attempts, message.attempts), isNull(emails.sentAt));
	try {
		const [recipient] = await database.select({ email: users.email, name: users.name })
			.from(technicianProfiles)
			.innerJoin(users, eq(users.id, technicianProfiles.userId))
			.where(eq(technicianProfiles.id, technicianId));
		if (!recipient?.email) throw new Error("Technician email is unavailable.");
		const siteUrl = getServerEnv().APP_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
		const { text, html } = technicianEmailMessage(kind, recipient.name, siteUrl);
		await send(recipient.email, `Technosys · ${messages[kind].title}`, text, html);
	} catch {
		const retryDelay = Math.min(60, 2 ** message.attempts) * minute;
		await database.update(emails).set({ nextAttemptAt: new Date(clock().getTime() + retryDelay) }).where(claim);
		return "failed";
	}
	await database.update(emails).set({ sentAt: clock() }).where(claim);
	return "sent";
}

export async function reconcileTechnicianEmails(database: Database, clock = () => new Date()) {
	const pending = await database.select({ technicianId: emails.technicianId, kind: emails.kind })
		.from(emails).where(due(clock())).orderBy(asc(emails.nextAttemptAt)).limit(10);
	let sent = 0;
	let failed = 0;
	for (const { technicianId, kind } of pending) {
		const status = await deliverTechnicianEmail(database, technicianId, kind, undefined, clock);
		if (status === "sent") sent++;
		if (status === "failed") failed++;
	}
	return { sent, failed };
}

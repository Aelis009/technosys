import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import type { db } from "../../../db/index.ts";
import {
	bookingChatMessages as messages,
	bookingChatReadPositions as cursors,
	bookingPayments as payments,
	bookingReservations as reservations,
	customerBookingRequests as requests,
} from "../../../db/schema.ts";
import type { ChatRole, markBookingChatInput, readBookingChatInput, sendBookingChatInput } from "./booking-chat-model.ts";
import { verifiedBooking } from "./paid-booking.server.ts";

type Database = Omit<typeof db, "$client">;
type Actor = { role: ChatRole; id: string };
type Reader = Pick<Database, "select">;
const pageSize = 25;

export function unreadBookingChat(role: ChatRole) {
	return sql<number>`case when ${verifiedBooking()} then (
		select count(*) from ${messages}
		where ${messages.requestId} = ${requests.id}
			and ${messages.threadId} = ${reservations.chatThreadId}
			and ${messages.sender} <> ${role}
			and ${messages.id} > coalesce((
				select ${cursors.lastReadId} from ${cursors}
				where ${cursors.requestId} = ${requests.id}
					and ${cursors.threadId} = ${reservations.chatThreadId}
					and ${cursors.participant} = ${role}
			), 0)
	) else 0 end`.mapWith(Number);
}

async function authorizedThread(database: Reader, actor: Actor, requestId: string, lock: "share" | "update") {
	const [thread] = await database.select({
		id: reservations.chatThreadId, status: requests.status, releasedAt: reservations.releasedAt,
	}).from(requests)
		.innerJoin(reservations, eq(reservations.requestId, requests.id))
		.innerJoin(payments, eq(payments.requestId, requests.id))
		.where(and(
			eq(requests.id, requestId), verifiedBooking(),
			actor.role === "customer" ? eq(requests.customerId, actor.id) : eq(reservations.technicianId, actor.id),
		))
		.for(lock, { of: [requests, reservations] });
	return thread ? { id: thread.id, writable: thread.status === "confirmed" && !thread.releasedAt } : null;
}

export async function readBookingChat(database: Database, actor: Actor, input: z.output<typeof readBookingChatInput>) {
	return database.transaction(async (tx) => {
		const thread = await authorizedThread(tx, actor, input.requestId, "share");
		if (!thread) return { ok: false as const };
		const rows = await tx.select({
			id: messages.id, body: messages.body, sender: messages.sender, createdAt: messages.createdAt,
		}).from(messages).where(and(
			eq(messages.requestId, input.requestId), eq(messages.threadId, thread.id),
			input.before === undefined ? undefined : lt(messages.id, input.before),
		)).orderBy(desc(messages.id)).limit(pageSize + 1);
		const page = rows.slice(0, pageSize).reverse();
		return {
			ok: true as const, threadId: thread.id, writable: thread.writable, role: actor.role,
			messages: page, nextBefore: rows.length > pageSize ? page[0].id : null,
		};
	});
}

export async function writeBookingChat(database: Database, actor: Actor, input: z.output<typeof sendBookingChatInput>) {
	return database.transaction(async (tx) => {
		// Serialize sends so a later read cursor cannot skip an uncommitted earlier message.
		const thread = await authorizedThread(tx, actor, input.requestId, "update");
		if (!thread || thread.id !== input.threadId) return "unavailable" as const;
		if (!thread.writable) return "closed" as const;

		const [inserted] = await tx.insert(messages).values({
			requestId: input.requestId, threadId: thread.id, sender: actor.role,
			clientMessageId: input.clientMessageId, body: input.body,
		}).onConflictDoNothing({
			target: [messages.requestId, messages.threadId, messages.sender, messages.clientMessageId],
		}).returning({ id: messages.id });
		if (inserted) return "sent" as const;
		const [previous] = await tx.select({ body: messages.body }).from(messages).where(and(
			eq(messages.requestId, input.requestId), eq(messages.threadId, thread.id),
			eq(messages.sender, actor.role), eq(messages.clientMessageId, input.clientMessageId),
		));
		return previous?.body === input.body ? "sent" as const : "conflict" as const;
	});
}

export async function markBookingChatRead(database: Database, actor: Actor, input: z.output<typeof markBookingChatInput>) {
	return database.transaction(async (tx) => {
		const thread = await authorizedThread(tx, actor, input.requestId, "share");
		if (!thread || thread.id !== input.threadId) return false;
		const [lastMessage] = await tx.select({ id: messages.id }).from(messages).where(and(
			eq(messages.requestId, input.requestId), eq(messages.threadId, thread.id),
			eq(messages.id, input.through), ne(messages.sender, actor.role),
		));
		if (!lastMessage) return false;
		await tx.insert(cursors).values({
			requestId: input.requestId, threadId: thread.id, participant: actor.role, lastReadId: lastMessage.id,
		}).onConflictDoUpdate({
			target: [cursors.requestId, cursors.threadId, cursors.participant],
			set: { lastReadId: sql`greatest(${cursors.lastReadId}, ${lastMessage.id})` },
		});
		return true;
	});
}

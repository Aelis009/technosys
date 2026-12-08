import { and, eq, gt, isNotNull, isNull, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import { bookingReservations as reservations, technicianWallets as wallets } from "../../../db/schema.ts";

type Reader = Pick<typeof db, "select">;

export function liveReservation(now: Date) {
	return and(isNull(reservations.confirmedAt), isNull(reservations.releasedAt), gt(reservations.expiresAt, now));
}

export function occupiedSlot(now: Date) {
	return and(isNull(reservations.releasedAt), or(isNotNull(reservations.confirmedAt), gt(reservations.expiresAt, now)));
}

export function unreservedSlot(database: Reader, technician: SQLWrapper | string, date: string, hour: SQLWrapper | number, now: Date) {
	return notExists(database.select({ id: reservations.requestId }).from(reservations).where(and(
		eq(reservations.technicianId, technician),
		eq(reservations.slotDate, date),
		eq(reservations.slotHour, hour),
		occupiedSlot(now),
	)));
}

export async function reservationBalances(database: Reader, technicianId: string, now: Date, required = "0") {
	const [row] = await database.select({
		reserved: sql<string>`coalesce(sum(${reservations.coins}), 0)::numeric(16,2)`,
		available: sql<string>`greatest(0, ${walletBalance(database, technicianId)} - coalesce(sum(${reservations.coins}), 0))::numeric(16,2)`,
		sufficient: sql<boolean>`${walletBalance(database, technicianId)} >= coalesce(sum(${reservations.coins}), 0) + ${required}::numeric`,
	}).from(reservations).where(and(eq(reservations.technicianId, technicianId), liveReservation(now)));
	return row;
}

function walletBalance(database: Reader, technicianId: string) {
	return sql`coalesce((${database.select({ balance: wallets.balance }).from(wallets).where(eq(wallets.technicianId, technicianId))}), 0)`;
}

import { and, eq, inArray } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	technicianAvailabilitySlots,
	technicianProfiles,
} from "../../../db/schema.ts";
import {
	type AvailabilityReadInput,
	type AvailabilitySaveInput,
	canAddAvailabilityHour,
	getAvailabilityClock,
} from "../../../features/technician/availabilitySchedule.ts";
import type { AuthenticatedTechnician } from "../../auth/guards.ts";

type Owner = Pick<AuthenticatedTechnician, "id" | "technicianProfileId">;
type ScheduleDb = Pick<typeof db, "select" | "transaction">;

export type AvailabilityResult =
	| {
			ok: true;
			date: string;
			hours: number[];
			clock: ReturnType<typeof getAvailabilityClock>;
	  }
	| {
			ok: false;
			reason: "past-date" | "elapsed-slot";
			clock: ReturnType<typeof getAvailabilityClock>;
	  }
	| { ok: false; reason: "ineligible" };

const eligibleOwner = (owner: Owner) =>
	and(
		eq(technicianProfiles.id, owner.technicianProfileId),
		eq(technicianProfiles.userId, owner.id),
		eq(technicianProfiles.verificationStatus, "approved"),
		eq(technicianProfiles.activeStatus, "active"),
	);

const dateScope = (owner: Owner, date: string) =>
	and(
		eq(technicianAvailabilitySlots.technicianId, owner.technicianProfileId),
		eq(technicianAvailabilitySlots.date, date),
	);

export async function readAvailabilitySchedule(
	database: ScheduleDb,
	owner: Owner,
	input: AvailabilityReadInput,
	now = new Date(),
): Promise<AvailabilityResult> {
	const clock = getAvailabilityClock(now);
	const date = input.date ?? clock.today;
	if (date < clock.today) return { ok: false, reason: "past-date", clock };

	const rows = await database
		.select({ hour: technicianAvailabilitySlots.startHour })
		.from(technicianProfiles)
		.leftJoin(technicianAvailabilitySlots, dateScope(owner, date))
		.where(eligibleOwner(owner))
		.orderBy(technicianAvailabilitySlots.startHour);
	if (!rows.length) return { ok: false, reason: "ineligible" };
	return {
		ok: true,
		date,
		hours: rows.flatMap(({ hour }) => (hour === null ? [] : [hour])),
		clock,
	};
}

export async function saveAvailabilitySchedule(
	database: ScheduleDb,
	owner: Owner,
	{ date, hours }: AvailabilitySaveInput,
	now = () => new Date(),
): Promise<AvailabilityResult> {
	return database.transaction(
		async (tx) => {
			// Serialize saves for this technician even when the date has no slots.
			// Recheck approval and active status as part of taking the lock.
			const [profile] = await tx
				.select({ id: technicianProfiles.id })
				.from(technicianProfiles)
				.where(eligibleOwner(owner))
				.for("update");
			if (!profile) return { ok: false, reason: "ineligible" };

			const scope = dateScope(owner, date);
			const rows = await tx
				.select({ hour: technicianAvailabilitySlots.startHour })
				.from(technicianAvailabilitySlots)
				.where(scope);
			const clock = getAvailabilityClock(now());
			if (date < clock.today) return { ok: false, reason: "past-date", clock };

			const saved = new Set(rows.map(({ hour }) => hour));
			const selected = new Set(hours);
			const additions = hours.filter((hour) => !saved.has(hour));
			if (
				additions.some((hour) => !canAddAvailabilityHour(date, hour, clock))
			) {
				return { ok: false, reason: "elapsed-slot", clock };
			}

			const removals = [...saved].filter((hour) => !selected.has(hour));
			if (removals.length) {
				await tx
					.delete(technicianAvailabilitySlots)
					.where(
						and(
							scope,
							inArray(technicianAvailabilitySlots.startHour, removals),
						),
					);
			}
			if (additions.length) {
				await tx.insert(technicianAvailabilitySlots).values(
					additions.map((startHour) => ({
						technicianId: owner.technicianProfileId,
						date,
						startHour,
					})),
				);
			}
			return { ok: true, date, hours: [...hours].sort((a, b) => a - b), clock };
		},
		{ isolationLevel: "read committed" },
	);
}

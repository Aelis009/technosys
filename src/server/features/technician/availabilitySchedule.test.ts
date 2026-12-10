import assert from "node:assert/strict";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import * as relations from "../../../db/relations.ts";
import * as schema from "../../../db/schema.ts";
import {
	availabilityHours,
	availabilityReadSchema,
	availabilitySaveSchema,
	canAddAvailabilityHour,
	getAvailabilityClock,
} from "../../../features/technician/availabilitySchedule.ts";
import {
	readAvailabilitySchedule,
	saveAvailabilitySchedule,
} from "./availabilitySchedule.server.ts";

const owner = {
	id: "00000000-0000-4000-8000-000000000001",
	technicianProfileId: "00000000-0000-4000-8000-000000000002",
};
const date = "2026-12-05";
const today = new Date("2026-12-05T03:30:00Z"); // 09:00 in Kolkata.
const clock = { today: date, hour: 9 };
const eligibleParams = [
	owner.technicianProfileId,
	owner.id,
	"approved",
	"active",
];
const dateParams = [owner.technicianProfileId, date];

interface Query {
	text: string;
	params: unknown[];
}

function mockDatabase(results: (unknown[][] | Error)[] = []) {
	const calls: Query[] = [];
	const client = {
		query(query: { text: string }, params: unknown[]) {
			calls.push({ text: query.text, params });
			const next = results.shift();
			assert.ok(next, `Unexpected query: ${query.text}`);
			if (next instanceof Error) throw next;
			return Promise.resolve({ rows: next });
		},
	} as unknown as Client;
	return {
		database: drizzle(client, { schema: { ...schema, ...relations } }),
		calls,
	};
}

test("schedule input accepts only unique one-hour starts and real dates, never an owner ID", () => {
	assert.deepEqual(
		availabilityHours,
		[8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
	);
	for (const hours of [[7], [20], [8.5], ["8"], [8, 8]]) {
		assert.equal(
			availabilitySaveSchema.safeParse({ date, hours }).success,
			false,
		);
	}
	for (const invalid of [
		"2026-02-29",
		"2026-13-01",
		"2026-1-01",
		`${date}T00:00:00Z`,
	]) {
		assert.equal(
			availabilityReadSchema.safeParse({ date: invalid }).success,
			false,
		);
		assert.equal(
			availabilitySaveSchema.safeParse({ date: invalid, hours: [] }).success,
			false,
		);
	}
	for (const field of ["id", "userId", "technicianId", "technicianProfileId"]) {
		assert.equal(
			availabilityReadSchema.safeParse({ date, [field]: owner.id }).success,
			false,
		);
		assert.equal(
			availabilitySaveSchema.safeParse({ date, hours: [], [field]: owner.id })
				.success,
			false,
		);
	}
	assert.equal(
		availabilitySaveSchema.safeParse({ date, hours: availabilityHours })
			.success,
		true,
	);
	assert.equal(
		availabilitySaveSchema.safeParse({ date, hours: [] }).success,
		true,
	);
});

test("Kolkata midnight and the exact hour boundary govern slot additions", () => {
	assert.deepEqual(getAvailabilityClock(new Date("2026-12-04T18:29:59.999Z")), {
		today: "2026-12-04",
		hour: 23,
	});
	assert.deepEqual(getAvailabilityClock(new Date("2026-12-04T18:30:00.000Z")), {
		today: date,
		hour: 0,
	});
	const before = getAvailabilityClock(new Date("2026-12-05T03:29:59.999Z"));
	assert.equal(canAddAvailabilityHour(date, 9, before), true);
	assert.equal(
		canAddAvailabilityHour(date, 9, getAvailabilityClock(today)),
		false,
	);
	assert.equal(
		canAddAvailabilityHour(date, 10, getAvailabilityClock(today)),
		true,
	);
	assert.equal(
		canAddAvailabilityHour("2026-12-06", 8, getAvailabilityClock(today)),
		true,
	);
	assert.equal(
		canAddAvailabilityHour("2026-12-04", 19, getAvailabilityClock(today)),
		false,
	);
});

test("read defaults to Kolkata today and scopes slots to the authenticated owner and date", async () => {
	const { database, calls } = mockDatabase([
		[[8], [19]], [[8, true, true], [19, true, false]],
		[[null]], [],
		[],
		[[8]], [[8, false, true]],
	]);
	assert.deepEqual(await readAvailabilitySchedule(database, owner, {}, today), {
		ok: true,
		date,
		hours: [8, 19],
		reservedHours: [8, 19],
		completedHours: [8],
		clock,
	});
	assert.match(
		calls[0].text,
		/left join "technician_availability_slots" on \("technician_availability_slots"\."technician_id" = \$1 and "technician_availability_slots"\."availability_date" = \$2\)/,
	);
	assert.match(
		calls[0].text,
		/where \("technician_profiles"\."id" = \$3 and "technician_profiles"\."user_id" = \$4 and "technician_profiles"\."verification_status" = \$5 and "technician_profiles"\."active_status" = \$6 and "technician_profiles"\."archived_at" is null\)/,
	);
	assert.deepEqual(calls[0].params, [...dateParams, ...eligibleParams]);
	assert.deepEqual(
		await readAvailabilitySchedule(
			database,
			owner,
			{ date: "2026-12-06" },
			today,
		),
		{
			ok: true,
			date: "2026-12-06",
			hours: [],
			reservedHours: [],
			completedHours: [],
			clock,
		},
	);
	assert.deepEqual(
		await readAvailabilitySchedule(database, owner, { date }, today),
		{
			ok: false,
			reason: "ineligible",
		},
	);
	assert.deepEqual(
		await readAvailabilitySchedule(
			database,
			owner,
			{ date: "2026-12-04" },
			today,
		),
		{
			ok: true,
			date: "2026-12-04",
			hours: [8],
			reservedHours: [],
			completedHours: [8],
			clock,
		},
	);
	assert.equal(calls.length, 7);
});

test("save locks the approved, active owner, then atomically diffs only their selected date", async () => {
	const { database, calls } = mockDatabase([
		[],
		[[owner.technicianProfileId]],
		[[8], [10]],
		[],
		[],
		[],
		[],
	]);
	assert.deepEqual(
		await saveAvailabilitySchedule(
			database,
			owner,
			{ date, hours: [19, 8] },
			() => today,
		),
		{
			ok: true,
			date,
			hours: [8, 19],
			reservedHours: [],
			completedHours: [],
			clock,
		},
	);
	assert.deepEqual(
		calls.map(({ text }) => text.split(" ")[0]),
		["begin", "select", "select", "select", "delete", "insert", "commit"],
	);
	assert.match(calls[0].text, /read committed/);
	assert.match(calls[1].text, /for update$/);
	assert.deepEqual(calls[1].params, eligibleParams);
	assert.match(
		calls[2].text,
		/"technician_id" = \$1 and "technician_availability_slots"\."availability_date" = \$2/,
	);
	assert.deepEqual(calls[2].params, dateParams);
	assert.match(
		calls[4].text,
		/"technician_id" = \$1 and "technician_availability_slots"\."availability_date" = \$2/,
	);
	assert.deepEqual(calls[4].params, [...dateParams, 10]);
	assert.deepEqual(calls[5].params, [...dateParams, 19]);
});

test("save rejects ineligible profiles, past dates and newly elapsed slots without writing", async () => {
	const ineligible = mockDatabase([[], [], []]);
	assert.deepEqual(
		await saveAvailabilitySchedule(
			ineligible.database,
			owner,
			{ date, hours: [] },
			() => today,
		),
		{
			ok: false,
			reason: "ineligible",
		},
	);
	assert.deepEqual(
		ineligible.calls.map(({ text }) => text.split(" ")[0]),
		["begin", "select", "commit"],
	);
	for (const [requestedDate, reason] of [
		["2026-12-04", "past-date"],
		[date, "elapsed-slot"],
	] as const) {
		const { database, calls } = mockDatabase([
			[],
			[[owner.technicianProfileId]],
			[[8], [10]],
			[],
		]);
		assert.deepEqual(
			await saveAvailabilitySchedule(
				database,
				owner,
				{ date: requestedDate, hours: [8, 9] },
				() => today,
			),
			{
				ok: false,
				reason,
				clock,
			},
		);
		assert.deepEqual(
			calls.map(({ text }) => text.split(" ")[0]),
			["begin", "select", "select", "commit"],
		);
	}
});

test("clear-all removes saved slots, including today's elapsed slots", async () => {
	const { database, calls } = mockDatabase([
		[],
		[[owner.technicianProfileId]],
		[[8], [12]],
		[],
		[],
		[],
	]);
	assert.deepEqual(
		await saveAvailabilitySchedule(
			database,
			owner,
			{ date, hours: [] },
			() => today,
		),
		{
			ok: true,
			date,
			hours: [],
			reservedHours: [],
			completedHours: [],
			clock,
		},
	);
	assert.deepEqual(
		calls.map(({ text }) => text.split(" ")[0]),
		["begin", "select", "select", "select", "delete", "commit"],
	);
	assert.deepEqual(calls[4].params, [...dateParams, 8, 12]);
});

test("a failed insert rolls back removals", async () => {
	const { database, calls } = mockDatabase([
		[],
		[[owner.technicianProfileId]],
		[[10]],
		[],
		[],
		new Error("insert failed"),
		[],
	]);
	await assert.rejects(
		saveAvailabilitySchedule(
			database,
			owner,
			{ date, hours: [19] },
			() => today,
		),
	);
	assert.deepEqual(
		calls.map(({ text }) => text.split(" ")[0]),
		["begin", "select", "select", "select", "delete", "insert", "rollback"],
	);
});

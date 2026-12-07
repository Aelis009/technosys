import { sql } from "drizzle-orm";
import type { db } from "../../../db/index.ts";
import {
	technicianProfileChangeRequests as changes,
	technicianProfiles as profiles,
	technicianServiceRequests as services,
} from "../../../db/schema.ts";

export type PendingReviewCounts = {
	applications: number;
	services: number;
	identity: number;
	bank: number;
};

export async function readPendingReviewCounts(
	database: Pick<typeof db, "execute">,
) {
	const { rows } = await database.execute<PendingReviewCounts>(sql`
		select
			(select count(*)::int from ${profiles}
			 where ${profiles.archivedAt} is null and ${profiles.verificationStatus} = 'pending') as applications,
			(select count(*)::int from ${services}
			 join ${profiles} on ${profiles.id} = ${services.technicianId}
			 where ${services.status} = 'pending' and ${profiles.archivedAt} is null) as services,
			replacements.identity,
			replacements.bank
		from (
			select
				count(*) filter (where ${changes.kind} = 'identity')::int as identity,
				count(*) filter (where ${changes.kind} = 'bank')::int as bank
			from ${changes}
			join ${profiles} on ${profiles.id} = ${changes.technicianId}
			where ${changes.status} = 'pending' and ${profiles.archivedAt} is null
		) replacements
	`);
	return rows[0];
}

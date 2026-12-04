import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { loginAttempts } from "../../../db/schema.ts";

type Database = Omit<typeof appDb, "$client">;

/** Atomic per-customer fixed window. Neither the pin nor the address is stored. */
export async function reserveCustomerGeocode(database: Database, ownerId: string) {
	const key = `customer-geocode:${createHash("sha256").update(ownerId).digest("hex")}`;
	const result = await database.execute(sql`
		insert into ${loginAttempts} ("identifier", "attempts", "updated_at")
		values (${key}, 1, now())
		on conflict ("identifier") do update set
			"attempts" = case when ${loginAttempts.updatedAt} <= now() - interval '1 minute' then 1 else ${loginAttempts.attempts} + 1 end,
			"updated_at" = case when ${loginAttempts.updatedAt} <= now() - interval '1 minute' then now() else ${loginAttempts.updatedAt} end
		where ${loginAttempts.updatedAt} <= now() - interval '1 minute' or ${loginAttempts.attempts} < 30
		returning 1
	`);
	return result.rows.length > 0;
}

import {
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	ilike,
	inArray,
	not,
	or,
	type SQLWrapper,
	sql,
} from "drizzle-orm";
import type { db as appDb } from "../../../db/index.ts";
import { addresses, roles, userRoles, users } from "../../../db/schema.ts";
import {
	type CustomerList,
	type CustomerSearch,
	customerPageSize,
	customerSearchPattern,
	getCustomerPage,
} from "./admin-model.ts";

type CustomerDatabase = Omit<typeof appDb, "$client">;

function nonblank(value: SQLWrapper) {
	return sql<
		string | null
	>`nullif(regexp_replace(${value}, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')`;
}

export async function listAdminCustomers(
	search: CustomerSearch,
	database?: CustomerDatabase,
): Promise<CustomerList> {
	const db = database ?? (await import("../../../db/index.ts")).db;
	return db.transaction(
		async (tx) => {
			const roleMembership = (names: string[]) =>
				tx
					.select({ match: sql`1` })
					.from(userRoles)
					.innerJoin(roles, eq(roles.id, userRoles.roleId))
					.where(
						and(eq(userRoles.userId, users.id), inArray(roles.name, names)),
					);
			// Match the customer portal's role boundary. Addresses are shared by
			// account types and have no field to distinguish a technician address.
			const customerOnly = and(
				exists(roleMembership(["customer"])),
				not(exists(roleMembership(["admin", "technician"]))),
			);
			const name = nonblank(users.name);
			const email = nonblank(users.email);
			const mobile = nonblank(users.mobile);
			const line = nonblank(addresses.addressLine);
			const street = nonblank(addresses.street);
			const city = nonblank(addresses.city);
			const pin = nonblank(addresses.pincode);
			const usableAddress = sql<boolean>`((${street} is not null or ${line} is not null)
				and ${city} is not null and coalesce(${pin} ~ '^[1-9][0-9]{5}$', false))`;
			const addressDisplay = nonblank(sql`concat_ws(', ',
				coalesce(${line}, nullif(concat_ws(' ', ${nonblank(addresses.houseNumber)}, ${street}), '')),
				${nonblank(addresses.area)}, ${city}, ${nonblank(addresses.state)}, ${pin})`);
			const ownedAddress = eq(addresses.userId, users.id);
			const hasUsableAddress = exists(
				tx
					.select({ match: sql`1` })
					.from(addresses)
					.where(and(ownedAddress, usableAddress)),
			);
			const isComplete = sql<boolean>`(${name} is not null and ${hasUsableAddress})`;
			const pattern = search.q && customerSearchPattern(search.q);
			const filter = and(
				search.status === "complete" ? isComplete : undefined,
				search.status === "incomplete" ? not(isComplete) : undefined,
				pattern
					? or(
							ilike(users.name, pattern),
							ilike(users.email, pattern),
							ilike(users.mobile, pattern),
							exists(
								tx
									.select({ match: sql`1` })
									.from(addresses)
									.where(
										and(
											ownedAddress,
											or(
												ilike(addressDisplay, pattern),
												ilike(addresses.street, pattern),
												ilike(addresses.houseNumber, pattern),
												ilike(addresses.label, pattern),
											),
										),
									),
							),
						)
					: undefined,
			);

			const [summary] = await tx
				.select({
					total: count(),
					complete: sql<number>`count(*) filter (where ${isComplete})`.mapWith(
						Number,
					),
				})
				.from(users)
				.where(customerOnly);
			const counts = {
				...summary,
				incomplete: summary.total - summary.complete,
			};
			const where = and(customerOnly, filter);
			const totalItems = filter
				? (await tx.select({ total: count() }).from(users).where(where))[0]
						.total
				: counts.total;
			const { page, offset } = getCustomerPage(totalItems, search.page);
			// Display one representative address: usable first, then default,
			// then newest. Search examines all saved addresses regardless.
			const address = tx
				.select({ value: addressDisplay })
				.from(addresses)
				.where(and(ownedAddress, sql`${addressDisplay} is not null`))
				.orderBy(
					desc(usableAddress),
					desc(addresses.isDefault),
					desc(addresses.createdAt),
					asc(addresses.id),
				)
				.limit(1);
			const rows = await tx
				.select({
					id: users.id,
					name,
					email,
					mobile,
					address: sql<string | null>`(${address})`,
					isComplete,
					registeredAt: users.createdAt,
				})
				.from(users)
				.where(where)
				.orderBy(desc(users.createdAt), asc(users.id))
				.limit(customerPageSize)
				.offset(offset);

			return {
				rows: rows.map((row) => ({
					...row,
					registeredAt: row.registeredAt.toISOString(),
				})),
				counts,
				totalItems,
				page,
			};
		},
		{ isolationLevel: "repeatable read", accessMode: "read only" },
	);
}

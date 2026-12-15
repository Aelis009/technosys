import { and, eq, sql, type SQLWrapper } from "drizzle-orm";
import { addresses, users } from "../../../db/schema.ts";

/** Use for both readiness and selecting addresses for a customer's future bookings. */
export function customerOwnsAddress(customerId: SQLWrapper | string) {
	return eq(addresses.userId, customerId);
}

export function nonblank(value: SQLWrapper) {
	return sql<string | null>`nullif(regexp_replace(${value}, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')`;
}

/**
 * Preserve support for older addresses with a street rather than an address
 * line. Invalid legacy rows remain visible but do not make a customer ready.
 */
export function usableCustomerAddress() {
	return sql<boolean>`((${nonblank(addresses.street)} is not null or ${nonblank(addresses.addressLine)} is not null)
		and ${nonblank(addresses.city)} is not null
		and coalesce(${nonblank(addresses.pincode)} ~ '^[1-9][0-9]{5}$', false))`;
}

export function customerContactReady() {
	return sql<boolean>`(${nonblank(users.name)} is not null
		and ${nonblank(users.mobile)} is not null and ${users.isMobileVerified}
		and ${nonblank(users.email)} is not null and ${users.isEmailVerified})`;
}

/** Correlated against users; usable in summary, filters, and booking queries. */
export function customerBookingReady() {
	const address = sql`select 1 from ${addresses} where ${and(customerOwnsAddress(users.id), usableCustomerAddress())}`;
	return sql<boolean>`(${customerContactReady()} and exists (${address}))`;
}

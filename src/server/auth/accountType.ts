export type AccountType = "admin" | "customer" | "technician";

/** An assignment never grants privileges belonging to another account type. */
export function effectiveRoles(
	accountType: AccountType,
	assigned: readonly (string | null)[],
): AccountType[] {
	return assigned.includes(accountType) ? [accountType] : [];
}

export const customerPageSize = 20;
export const maxCustomerSearchLength = 100;

export interface CustomerSearch {
	q?: string;
	status?: "complete" | "incomplete";
	page?: number;
}

export function parseCustomerSearch(
	raw: Record<string, unknown>,
): CustomerSearch {
	// TanStack may deserialize a numeric search term, such as a PIN.
	const q =
		typeof raw.q === "string" ||
		typeof raw.q === "number" ||
		typeof raw.q === "boolean"
			? String(raw.q)
					.replaceAll("\0", "")
					.trim()
					.slice(0, maxCustomerSearchLength)
			: "";
	const page =
		typeof raw.page === "number" ||
		(typeof raw.page === "string" && /^\d+$/.test(raw.page))
			? Number(raw.page)
			: 1;
	return {
		q: q || undefined,
		status:
			raw.status === "complete" || raw.status === "incomplete"
				? raw.status
				: undefined,
		page: Number.isSafeInteger(page) && page > 1 ? page : undefined,
	};
}

export function customerSearchPattern(q: string) {
	return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

export function getCustomerPage(totalItems: number, requestedPage = 1) {
	const page = Math.max(
		1,
		Math.min(requestedPage, Math.ceil(totalItems / customerPageSize)),
	);
	return { page, offset: (page - 1) * customerPageSize };
}

export interface CustomerList {
	rows: Array<{
		id: string;
		name: string | null;
		email: string | null;
		mobile: string | null;
		address: string | null;
		isComplete: boolean;
		registeredAt: string;
	}>;
	counts: { total: number; complete: number; incomplete: number };
	totalItems: number;
	page: number;
}

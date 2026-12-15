import { z } from "zod";

export const bookingPageSize = 10;
export const bookingPageSearch = z.coerce.number().int().min(1).max(100_000).optional().catch(undefined);

export function bookingListPage(total: number, requestedPage: number) {
	const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / bookingPageSize)));
	return { page, offset: (page - 1) * bookingPageSize };
}

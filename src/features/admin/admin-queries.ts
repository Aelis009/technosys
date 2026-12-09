import { liveQuery } from "#/features/live/live-query";
import { getAdminBookingFeedback } from "#/server/features/admin/booking-feedback";
import { getTechnicianControlHistory } from "#/server/features/admin/technician-controls";
import { getTechnicianCounts, getTechnicianRequest, getTechnicianRequests, type listSchema } from "#/server/features/admin/technicians";
import { getAdminCustomers } from "#/server/features/customer/admin-list";
import type { parseCustomerSearch } from "#/server/features/customer/admin-model";
import { getAdminCategories } from "#/server/features/service-categories/admin-list";
import type { parseCategorySearch } from "#/server/features/service-categories/admin-model";
import { getAdminPackages } from "#/server/features/subscriptions/functions";
import type { packageSearch } from "#/server/features/subscriptions/model";
import { getAdminBankChanges, getAdminIdentityChanges } from "#/server/features/technician/replacement-functions";
import { getAdminServiceRequests, getTechnicianServiceHistory } from "#/server/features/technician/service-requests";

export function adminFeedbackQuery(scope: string, search: { tab?: "complaints"; page?: number }) {
	return liveQuery(scope, ["admin-feedback", search], ["admin"],
		({ signal }) => getAdminBookingFeedback({ data: search, signal }));
}

export function adminCategoriesQuery(scope: string, kind: "main" | "sub", search: ReturnType<typeof parseCategorySearch>) {
	return liveQuery(scope, ["admin-categories", kind, search], ["catalog"], async ({ signal }) => {
		const result = await getAdminCategories({ data: { kind, search }, signal });
		if (result.status === "unavailable" || (result.status === "admin" && !result.list)) {
			throw new Error("Categories couldn’t be loaded.");
		}
		return result;
	});
}

export function adminCustomersQuery(scope: string, data: ReturnType<typeof parseCustomerSearch>) {
	return liveQuery(scope, ["admin-customers", data], ["admin"], async ({ signal }) => {
		const result = await getAdminCustomers({ data, signal });
		if (result.status === "unavailable" || (result.status === "admin" && !result.list)) {
			throw new Error("Customers couldn’t be loaded.");
		}
		return result;
	});
}

export function adminPackagesQuery(scope: string, data: ReturnType<typeof packageSearch.parse>) {
	return liveQuery(scope, ["admin-packages", data], ["admin"],
		({ signal }) => getAdminPackages({ data, signal }));
}

export function technicianCountsQuery(scope: string) {
	return liveQuery(scope, ["technician-counts"], ["admin"], ({ signal }) => getTechnicianCounts({ signal }));
}

export function adminTechniciansQuery(scope: string, data: ReturnType<typeof listSchema.parse>) {
	return liveQuery(scope, ["admin-technicians", data], ["admin", "catalog"],
		({ signal }) => getTechnicianRequests({ data, signal }));
}

export function adminServiceRequestsQuery(scope: string, status: "all" | "pending" | "approved" | "rejected") {
	return liveQuery(scope, ["admin-service-requests", status], ["admin", "catalog"],
		({ signal }) => getAdminServiceRequests({ data: { status }, signal }));
}

export function adminTechnicianDetailQuery(scope: string, data: string) {
	return liveQuery(scope, ["admin-technician", data], ["admin", "catalog"], ({ signal }) => Promise.all([
		getTechnicianRequest({ data, signal }),
		getAdminBankChanges({ data, signal }),
		getAdminIdentityChanges({ data, signal }),
		getTechnicianServiceHistory({ data, signal }),
		getTechnicianControlHistory({ data, signal }),
	]));
}

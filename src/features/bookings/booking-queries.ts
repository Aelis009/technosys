import { liveQuery } from "#/features/live/live-query";
import {
	getBookingAvailableHours, getBookingCoverage, getCustomerBookingOptions, getCustomerBookingRequests,
} from "#/server/features/bookings/customer-requests";
import { getTechnicianBookingOffers } from "#/server/features/bookings/technician-offers";
import { getTechnicianBookings, getTechnicianFeedback } from "#/server/features/bookings/technician-bookings";
import { getBookingRescheduleHours, getPublicBookingReviews } from "#/server/features/bookings/booking-visit";

export function customerBookingsQuery(scope: string, page = 1) {
	return liveQuery(scope, page === 1 ? ["customer-bookings"] : ["customer-bookings", page],
		["booking", "chat", "catalog", "profile"],
		({ signal }) => getCustomerBookingRequests({ data: { page }, signal }));
}

export function bookingOptionsQuery(scope: string) {
	return liveQuery(scope, ["booking-options"], ["profile"],
		({ signal }) => getCustomerBookingOptions({ signal }));
}

export function bookingCoverageQuery(scope: string, data: { addressId: string; categoryId: string }, pin?: string, revision?: number) {
	return liveQuery(scope, ["booking-coverage", data, pin, revision], ["catalog", "supply", "profile"],
		({ signal }) => getBookingCoverage({ data, signal }));
}

export function bookingHoursQuery(
	scope: string,
	data: { addressId: string; categoryId: string; subcategoryId: string; date: string },
	pin?: string,
	revision?: number,
) {
	return liveQuery(scope, ["booking-hours", data, pin, revision], ["catalog", "supply", "profile"],
		({ signal }) => getBookingAvailableHours({ data, signal }));
}

export function technicianOffersQuery(scope: string) {
	return liveQuery(scope, ["technician-offers"], ["booking", "wallet", "catalog", "availability", "profile"],
		({ signal }) => getTechnicianBookingOffers({ signal }));
}

export function technicianBookingsQuery(scope: string, view: "active" | "completed" | "cancelled", page: number) {
	return liveQuery(scope, ["technician-bookings", view, page], ["booking", "chat", "profile"],
		({ signal }) => getTechnicianBookings({ data: { view, page }, signal }));
}

export function technicianFeedbackQuery(scope: string, page: number) {
	return liveQuery(scope, ["technician-feedback", page], ["booking"],
		({ signal }) => getTechnicianFeedback({ data: { page }, signal }));
}

export function rescheduleHoursQuery(scope: string, data: { requestId: string; date: string }) {
	return liveQuery(scope, ["booking-reschedule-hours", data], ["booking", "supply", "catalog"],
		({ signal }) => getBookingRescheduleHours({ data, signal }));
}

export function publicBookingReviewsQuery(serviceId: string) {
	return liveQuery(null, ["booking-reviews", serviceId], ["catalog"],
		({ signal }) => getPublicBookingReviews({ data: serviceId, signal }));
}

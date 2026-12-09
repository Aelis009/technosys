import assert from "node:assert/strict";
import { test } from "node:test";
import {
	getAdminNavItems,
	getTechnicianNavItems,
	type LayoutUser,
} from "./navigation.ts";

test("admin navigation enables Customers, Subscriptions and Feedback", () => {
	const items = getAdminNavItems();
	const customers = items.find((item) => item.id === "customers");
	assert.equal(customers?.to, "/admin/customers");
	assert.ok(!customers.comingSoon);
	assert.equal(
		items.find((item) => item.id === "subscriptions")?.to,
		"/admin/subscriptions",
	);
	assert.equal(
		items.find((item) => item.id === "subscriptions")?.comingSoon,
		undefined,
	);
	const feedback = items.find((item) => item.id === "feedback");
	assert.equal(feedback?.to, "/admin/feedback");
	assert.ok(feedback && !feedback.comingSoon);
	assert.equal(items.find((item) => item.id === "categories")?.children, undefined);
});

test("availability appears only in the approved active technician menu", () => {
	const technician: LayoutUser = {
		id: "technician",
		name: "Technician",
		roles: ["technician"],
		technicianStatus: {
			verificationStatus: "approved",
			activeStatus: "active",
		},
	};
	const items = getTechnicianNavItems(technician);
	assert.equal(items[0]?.to, "/technician/dashboard");
	const availability = items.find((item) => item.id === "availability");
	assert.equal(availability?.to, "/technician/availability");
	assert.ok(!availability.comingSoon);
	assert.equal(
		items.find((item) => item.id === "subscription")?.comingSoon,
		undefined,
	);
	const feedback = items.find((item) => item.id === "feedback");
	assert.equal(feedback?.to, "/technician/feedback");
	assert.ok(feedback && !feedback.comingSoon);
	assert.deepEqual(
		getTechnicianNavItems({
			...technician,
			technicianStatus: {
				verificationStatus: "pending",
				activeStatus: "active",
			},
		}).map((item) => item.to),
		["/technician/status"],
	);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerTable } from "./CustomerAdminPage";

test("renders a read-only customer row and handles missing fields", () => {
	const registeredAt = "2025-04-02T19:00:00.000Z";
	const html = renderToStaticMarkup(
		<CustomerTable
			rows={[
				{
					id: "synthetic",
					name: null,
					email: null,
					mobile: "9000000000",
					address: null,
					isComplete: false,
					registeredAt,
				},
			]}
		/>,
	);
	for (const heading of [
		"Customer",
		"Contact",
		"Address",
		"Status",
		"Registered",
	]) {
		assert.ok(html.includes(`>${heading}</th>`), heading);
	}
	assert.match(html, /Name not provided/);
	assert.match(html, /9000000000/);
	assert.match(html, /No saved address/);
	assert.match(html, /Incomplete/);
	assert.ok(
		html.includes(`<time dateTime="${registeredAt}">3 Apr 2025</time>`),
	);
	assert.doesNotMatch(html, /<button|<input|<a /);
});

test("shows an empty state for an empty result page", () => {
	assert.match(
		renderToStaticMarkup(<CustomerTable rows={[]} />),
		/No customers found/,
	);
});

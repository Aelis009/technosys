import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { liveQuery, refreshLiveQueries } from "./live-query.ts";

test("live events refresh matching active queries and mark matching inactive queries stale", async (t) => {
	const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
	t.after(() => client.clear());
	let bookingReads = 0;
	let catalogReads = 0;
	const bookings = liveQuery("customer", ["bookings"], ["booking"], async () => ++bookingReads);
	const inactive = liveQuery("technician", ["offers"], ["booking"], async () => 1);
	const catalog = liveQuery(null, ["catalog"], ["catalog"], async () => ++catalogReads);
	await Promise.all([client.fetchQuery(bookings), client.fetchQuery(inactive), client.fetchQuery(catalog)]);
	t.after(new QueryObserver(client, bookings).subscribe(() => {}));
	t.after(new QueryObserver(client, catalog).subscribe(() => {}));

	await refreshLiveQueries(client, new Set(["booking"]), false, false);
	assert.equal(bookingReads, 2);
	assert.equal(catalogReads, 1);
	assert.equal(client.getQueryState(inactive.queryKey)?.isInvalidated, true);

	await refreshLiveQueries(client, new Set(), true, false);
	assert.equal(bookingReads, 3);
	assert.equal(catalogReads, 2);
});

test("overlapping fallback ticks share a query and keep its last successful data on failure", async (t) => {
	const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
	t.after(() => client.clear());
	let fail!: (error: Error) => void;
	const attempt = new Promise<number>((_resolve, reject) => { fail = reject; });
	let reads = 0;
	const query = liveQuery("customer", ["booking"], ["booking"], ({ signal }) => {
		reads++;
		assert.equal(signal.aborted, false);
		return attempt;
	});
	client.setQueryData(query.queryKey, 1);
	t.after(new QueryObserver(client, query).subscribe(() => {}));

	const firstTick = refreshLiveQueries(client, new Set(), false, true);
	const secondTick = refreshLiveQueries(client, new Set(), false, true);
	assert.equal(reads, 1);
	assert.equal(client.getQueryData(query.queryKey), 1);
	fail(new Error("Temporary network failure"));
	await Promise.all([firstTick, secondTick]);
	assert.equal(client.getQueryData(query.queryKey), 1);
});

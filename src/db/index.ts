import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { getServerEnv } from "../server/env.ts";
import * as relations from "./relations.ts";
import * as schema from "./schema.ts";

function createDatabase(requestScoped: boolean) {
	const pool = new Pool({
		connectionString: getServerEnv().DATABASE_URL,
		...(requestScoped ? { max: 4, connectionTimeoutMillis: 5000 } : {}),
	});
	const database = drizzle(pool, { schema: { ...schema, ...relations } });
	return { pool, database };
}

type Connection = ReturnType<typeof createDatabase>;
type DatabaseScope = { connection?: Connection };
const requestConnections = new AsyncLocalStorage<DatabaseScope>();
const shared: DatabaseScope = {};

export const db = new Proxy({} as Connection["database"], {
	get(_target, property) {
		const request = requestConnections.getStore();
		const scope = request ?? shared;
		scope.connection ??= createDatabase(request !== undefined);
		const { database } = scope.connection;
		const value = Reflect.get(database, property);
		return typeof value === "function" ? value.bind(database) : value;
	},
});

export function withRequestDatabase<T>(handle: (close: () => Promise<void>) => T) {
	const request: DatabaseScope = {};
	return requestConnections.run(request, () =>
		handle(async () => { await request.connection?.pool.end(); }),
	);
}

export async function closeDb(): Promise<void> {
	await shared.connection?.pool.end();
}

import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, getTableColumns, gt, ilike, isNull, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { db } from "../../../db/index.ts";
import {
	subscriptionPackages as packages,
	subscriptionPurchases as purchases,
	technicianWallets as wallets,
} from "../../../db/schema.ts";
import {
	historyPageSize,
	type PackageHighlight,
	type packageInput,
	packagePageSize,
	type packageSearch,
} from "./model.ts";
import {
	type GatewayPayment,
	matchesCapturedPayment,
} from "./razorpay.server.ts";

// Rank the full catalog before applying admin search or pagination. Inactive
// packages never influence the colors or highlights technicians see.
const priceRank = sql`row_number() over (
	partition by ${packages.isActive} order by ${packages.pricePaise}, ${packages.id}
)`;
const catalog = new QueryBuilder().select({
	...getTableColumns(packages),
	planIndex: sql<number>`(${priceRank} - 1)::int`.as("plan_index"),
	highlight: sql<PackageHighlight | null>`case
		when not ${packages.isActive} or count(*) over (partition by ${packages.isActive}) < 2 then null
		when ${priceRank} = 1 then 'Popular'
		when row_number() over (
			partition by ${packages.isActive}
			order by ${packages.pricePaise} / ${packages.coins}, ${packages.pricePaise}, ${packages.id}
		) = 1 then 'Recommended'
	end`.as("highlight"),
}).from(packages).as("package_catalog");

export async function listPackages({
	q,
	status,
	page = 1,
}: z.infer<typeof packageSearch>) {
	const filter = and(
		status ? eq(catalog.isActive, status === "active") : undefined,
		q ? ilike(catalog.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`) : undefined,
	);
	const [summary, filtered] = await Promise.all([
		db
			.select({
				total: count(),
				active:
					sql<number>`count(*) filter (where ${packages.isActive})`.mapWith(
						Number,
					),
			})
			.from(packages),
		db.select({ total: count() }).from(catalog).where(filter),
	]);
	const totalPages = Math.max(
		1,
		Math.ceil(filtered[0].total / packagePageSize),
	);
	const currentPage = Math.min(page, totalPages);
	const items = await db
		.select()
		.from(catalog)
		.where(filter)
		.orderBy(asc(catalog.pricePaise), asc(catalog.id))
		.limit(packagePageSize)
		.offset((currentPage - 1) * packagePageSize);
	return {
		items,
		...summary[0],
		totalItems: filtered[0].total,
		page: currentPage,
	};
}

export async function savePackage({
	id,
	price,
	...fields
}: z.infer<typeof packageInput>) {
	const values = { ...fields, pricePaise: price, updatedAt: new Date() };
	if (!id) {
		await db.insert(packages).values(values);
		return true;
	}
	return !!(
		await db
			.update(packages)
			.set(values)
			.where(eq(packages.id, id))
			.returning({ id: packages.id })
	).length;
}

export async function setPackageStatus(id: string, isActive: boolean) {
	return !!(
		await db
			.update(packages)
			.set({ isActive, updatedAt: new Date() })
			.where(eq(packages.id, id))
			.returning({ id: packages.id })
	).length;
}

export async function readTechnicianSubscriptions(
	technicianId: string,
	page: number,
) {
	const [plans, wallet, counts] = await Promise.all([
		db
			.select()
			.from(catalog)
			.where(eq(catalog.isActive, true))
			.orderBy(asc(catalog.pricePaise), asc(catalog.id)),
		db
			.select({ balance: wallets.balance })
			.from(wallets)
			.where(eq(wallets.technicianId, technicianId)),
		db
			.select({
				total: count(),
				paid: sql<number>`count(${purchases.paidAt})`.mapWith(Number),
			})
			.from(purchases)
			.where(eq(purchases.technicianId, technicianId)),
	]);
	const totalPages = Math.max(1, Math.ceil(counts[0].total / historyPageSize));
	const currentPage = Math.min(page, totalPages);
	const history = await db
		.select({
			id: purchases.id,
			name: purchases.packageName,
			amount: purchases.pricePaise,
			coins: purchases.coins,
			createdAt: purchases.createdAt,
			paidAt: purchases.paidAt,
		})
		.from(purchases)
		.where(eq(purchases.technicianId, technicianId))
		.orderBy(desc(purchases.createdAt), desc(purchases.id))
		.limit(historyPageSize)
		.offset((currentPage - 1) * historyPageSize);
	return {
		plans,
		history,
		...counts[0],
		balance: wallet[0]?.balance ?? "0.00",
		totalPages,
		page: currentPage,
	};
}

export function startPurchase(
	technicianId: string,
	packageId: string,
	createOrder: (amount: number, receipt: string) => Promise<string>,
) {
	return db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`purchase:${technicianId}:${packageId}`}, 0))`,
		);
		const [plan] = await tx
			.select()
			.from(packages)
			.where(and(eq(packages.id, packageId), eq(packages.isActive, true)));
		if (!plan) return null;
		const [pending] = await tx
			.select()
			.from(purchases)
			.where(
				and(
					eq(purchases.technicianId, technicianId),
					eq(purchases.packageId, plan.id),
					isNull(purchases.paidAt),
					eq(purchases.pricePaise, plan.pricePaise),
					eq(purchases.coins, plan.coins),
					eq(purchases.packageName, plan.name),
					gt(purchases.createdAt, new Date(Date.now() - 15 * 60_000)),
				),
			)
			.orderBy(desc(purchases.createdAt))
			.limit(1);
		if (pending) return { order: pending, reused: true };
		const id = randomUUID();
		const providerOrderId = await createOrder(plan.pricePaise, id);
		const [order] = await tx
			.insert(purchases)
			.values({
				id,
				technicianId,
				packageId,
				providerOrderId,
				packageName: plan.name,
				pricePaise: plan.pricePaise,
				coins: plan.coins,
			})
			.returning();
		return { order, reused: false };
	});
}

export async function getOwnedPurchase(technicianId: string, orderId: string) {
	const [order] = await db
		.select()
		.from(purchases)
		.where(
			and(
				eq(purchases.technicianId, technicianId),
				eq(purchases.providerOrderId, orderId),
			),
		);
	return order;
}

export async function checkOwnedPurchase(
	technicianId: string,
	purchaseId: string,
	listPayments: (orderId: string) => Promise<GatewayPayment[]>,
	database: Pick<typeof db, "select" | "transaction"> = db,
) {
	const [order] = await database.select().from(purchases)
		.where(and(eq(purchases.id, purchaseId), eq(purchases.technicianId, technicianId)));
	if (!order) return "unavailable" as const;
	if (order.paidAt) return "paid" as const;

	const payments = await listPayments(order.providerOrderId);
	const captured = payments.filter((payment) => matchesCapturedPayment(order, payment));
	if (captured.length > 1) return "unavailable" as const;
	if (captured.length === 0) {
		// Only an untouched order or one with exclusively failed attempts can reopen.
		if (payments.every((payment) => payment.status === "failed")) return "unpaid" as const;
		if (payments.some((payment) => payment.status === "captured" || payment.status === "refunded")) {
			return "unavailable" as const;
		}
		return "pending" as const;
	}
	const result = await applyCapturedPayment(captured[0], technicianId, database);
	return result === "paid" ? "paid" as const : "unavailable" as const;
}

export async function applyCapturedPayment(
	payment: GatewayPayment,
	technicianId?: string,
	database: Pick<typeof db, "transaction"> = db,
) {
	return database.transaction(async (tx) => {
		const [order] = await tx
			.select()
			.from(purchases)
			.where(
				and(
					eq(purchases.providerOrderId, payment.order_id),
					technicianId ? eq(purchases.technicianId, technicianId) : undefined,
				),
			)
			.for("update");
		if (!order) return "unknown" as const;
		if (!matchesCapturedPayment(order, payment)) return "invalid" as const;
		if (order.providerPaymentId)
			return order.providerPaymentId === payment.id
				? ("paid" as const)
				: ("invalid" as const);
		const now = new Date();
		await tx
			.update(purchases)
			.set({ providerPaymentId: payment.id, paidAt: now })
			.where(eq(purchases.id, order.id));
		await tx
			.insert(wallets)
			.values({
				technicianId: order.technicianId,
				balance: order.coins,
				updatedAt: now,
			})
			.onConflictDoUpdate({
				target: wallets.technicianId,
				set: {
					balance: sql`${wallets.balance} + ${order.coins}::numeric`,
					updatedAt: now,
				},
			});
		return "paid" as const;
	});
}

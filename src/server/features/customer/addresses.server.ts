import { and, asc, desc, eq } from "drizzle-orm";
import { addresses, users } from "../../../db/schema.ts";
import type { db as appDb } from "../../../db/index.ts";
import type { z } from "zod";
import type { customerAddressSchema } from "./address-model.ts";
import { customerOwnsAddress } from "./readiness.server.ts";

type Database = Omit<typeof appDb, "$client">;
type AddressInput = z.infer<typeof customerAddressSchema>;

export async function mutateCustomerAddress(
	database: Database,
	userId: string,
	action: { kind: "save"; data: AddressInput } | { kind: "delete"; id: string } | { kind: "default"; id: string },
) {
	return database.transaction(async (tx) => {
		let savedId: string | undefined;
		const [owner] = await tx.select({ id: users.id }).from(users)
			.where(and(eq(users.id, userId), eq(users.accountType, "customer")))
			.for("update");
		if (!owner) throw new Error("Customer account not found.");
		const id = action.kind === "save" ? action.data.id : action.id;
		if (id) {
			const [existing] = await tx.select({ id: addresses.id }).from(addresses)
				.where(and(eq(addresses.id, id), customerOwnsAddress(userId))).limit(1);
			if (!existing) throw new Error("Address not found.");
		}
		if (action.kind === "delete") {
			await tx.delete(addresses).where(and(eq(addresses.id, action.id), customerOwnsAddress(userId)));
		} else {
			const [currentDefault] = await tx.select({ id: addresses.id }).from(addresses)
				.where(and(customerOwnsAddress(userId), eq(addresses.isDefault, true))).limit(1);
			const makeDefault = action.kind === "default" || action.data.isDefault || !currentDefault;
			if (makeDefault) await tx.update(addresses).set({ isDefault: false })
				.where(and(customerOwnsAddress(userId), eq(addresses.isDefault, true)));
			if (action.kind === "default") {
				await tx.update(addresses).set({ isDefault: true, updatedAt: new Date() })
					.where(and(eq(addresses.id, action.id), customerOwnsAddress(userId)));
			} else {
				const { id: addressId, isDefault: _default, latitude, longitude, ...fields } = action.data;
				// Editing the current default without selecting another cannot leave the list without one.
				const isDefault = makeDefault || currentDefault?.id === addressId;
				const values = { ...fields, area: fields.area || null, latitude: latitude || null,
					longitude: longitude || null, isDefault, updatedAt: new Date() };
				if (addressId) {
					await tx.update(addresses).set(values)
						.where(and(eq(addresses.id, addressId), customerOwnsAddress(userId)));
					savedId = addressId;
				} else {
					const [saved] = await tx.insert(addresses).values({ ...values, userId }).returning({ id: addresses.id });
					savedId = saved.id;
				}
			}
		}
		// If the default was deleted, promote a deterministic remaining address.
		const remaining = await tx.select({ id: addresses.id, isDefault: addresses.isDefault })
			.from(addresses).where(customerOwnsAddress(userId))
			.orderBy(desc(addresses.isDefault), asc(addresses.createdAt), asc(addresses.id));
		if (remaining.length && !remaining[0].isDefault) {
			await tx.update(addresses).set({ isDefault: true, updatedAt: new Date() })
				.where(and(eq(addresses.id, remaining[0].id), customerOwnsAddress(userId)));
		}
		return savedId;
	});
}

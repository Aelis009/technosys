import { createServerFn } from "@tanstack/react-start";
import { and, asc, desc, eq } from "drizzle-orm";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { addressIdSchema, customerAddressSchema } from "./address-model.ts";

async function customer() {
	const { requireAuthenticatedUser, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireAuthenticatedUser();
	if (!user.roles.includes("customer") || user.roles.includes("admin") || user.roles.includes("technician"))
		throw new AuthorizationError();
	return user;
}

export const getCustomerProfile = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const user = await customer();
	const { db } = await import("../../../db/index.ts");
	const { addresses, customerProfiles, users } = await import("../../../db/schema.ts");
	const { customerBookingReady, customerOwnsAddress, usableCustomerAddress } = await import("./readiness.server.ts");
	const [profile] = await db.select({
		name: users.name, mobile: users.mobile, isMobileVerified: users.isMobileVerified,
		email: users.email, isEmailVerified: users.isEmailVerified, ready: customerBookingReady(),
	}).from(users).where(and(eq(users.id, user.id), eq(users.accountType, "customer")));
	if (!profile) throw new Error("Customer account not found.");
	const saved = await db.select({
		id: addresses.id, label: addresses.label, addressLine: addresses.addressLine, street: addresses.street,
		area: addresses.area, city: addresses.city, state: addresses.state, pincode: addresses.pincode,
		latitude: addresses.latitude, longitude: addresses.longitude, isDefault: addresses.isDefault,
		isUsable: usableCustomerAddress(),
	}).from(addresses).where(customerOwnsAddress(user.id))
		.orderBy(desc(addresses.isDefault), asc(addresses.createdAt), asc(addresses.id));
	const [photo] = await db.select({ id: customerProfiles.profileImagePublicId })
		.from(customerProfiles).where(eq(customerProfiles.userId, user.id)).limit(1);
	return { ...profile, addresses: saved, hasPhoto: !!photo?.id };
});

export const saveCustomerAddress = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => customerAddressSchema.parse(raw))
	.handler(async ({ data }) => {
		const user = await customer();
		const { db } = await import("../../../db/index.ts");
		const { mutateCustomerAddress } = await import("./addresses.server.ts");
		const id = await mutateCustomerAddress(db, user.id, { kind: "save", data });
		if (!id) throw new Error("Address could not be saved.");
		return { success: true, id };
	});

export const deleteCustomerAddress = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => addressIdSchema.parse(raw))
	.handler(async ({ data }) => {
		const user = await customer();
		const { db } = await import("../../../db/index.ts");
		const { mutateCustomerAddress } = await import("./addresses.server.ts");
		await mutateCustomerAddress(db, user.id, { kind: "delete", id: data.id });
		return { success: true };
	});

export const defaultCustomerAddress = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((raw: unknown) => addressIdSchema.parse(raw))
	.handler(async ({ data }) => {
		const user = await customer();
		const { db } = await import("../../../db/index.ts");
		const { mutateCustomerAddress } = await import("./addresses.server.ts");
		await mutateCustomerAddress(db, user.id, { kind: "default", id: data.id });
		return { success: true };
	});

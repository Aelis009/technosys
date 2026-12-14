import { and, desc, eq } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import {
	addresses, serviceCategories, technicianBankDetails, technicianProfileChangeRequests,
	technicianProfiles, technicianServiceCategories, technicianServiceRequests,
} from "../../../db/schema.ts";
import type { AuthenticatedUser } from "../../auth/session.ts";
import { loadProfileSections } from "./profile-page-sections.ts";
import { listTechnicianSubcategoryServices } from "./subcategory-services.server.ts";

type Owner = { user: AuthenticatedUser; profile: Pick<typeof technicianProfiles.$inferSelect, "id" | "verificationStatus" | "activeStatus" | "archivedAt"> };

export async function readProfile(owner: { user: AuthenticatedUser; profile: { id: string } }) {
	const [details] = await db.select({
		gender: technicianProfiles.gender, dateOfBirth: technicianProfiles.dateOfBirth,
	}).from(technicianProfiles).where(eq(technicianProfiles.id, owner.profile.id)).limit(1);
	const [address] = await db.select({
		addressLine: addresses.addressLine, area: addresses.area, city: addresses.city,
		state: addresses.state, pincode: addresses.pincode,
		latitude: addresses.latitude, longitude: addresses.longitude,
	}).from(addresses).where(and(eq(addresses.userId, owner.user.id), eq(addresses.isDefault, true))).limit(1);
	return {
		name: owner.user.name ?? "", email: owner.user.email ?? "", mobile: owner.user.mobile ?? "",
		gender: details?.gender ?? "", dateOfBirth: details?.dateOfBirth ?? "",
		addressLine: address?.addressLine ?? "", area: address?.area ?? "", city: address?.city ?? "",
		state: address?.state ?? "", pincode: address?.pincode ?? "",
		pin: address?.latitude != null && address.longitude != null
			? { lat: Number(address.latitude), lon: Number(address.longitude) }
			: null,
	};
}

export async function readCategories(profileId: string) {
	const rows = await db.select({ name: serviceCategories.name })
		.from(technicianServiceCategories)
		.innerJoin(serviceCategories, eq(serviceCategories.id, technicianServiceCategories.categoryId))
		.where(and(eq(technicianServiceCategories.technicianId, profileId), eq(technicianServiceCategories.isEnabled, true)))
		.orderBy(serviceCategories.name);
	return rows.map(({ name }) => name);
}

export async function readBankChanges(profileId: string) {
	const [current] = await db.select({
		holder: technicianBankDetails.accountHolderName, account: technicianBankDetails.accountNumberEncrypted,
		ifsc: technicianBankDetails.ifscCode,
	}).from(technicianBankDetails).where(eq(technicianBankDetails.technicianId, profileId)).limit(1);
	const changes = technicianProfileChangeRequests;
	const rows = await db.select({ id: changes.id, status: changes.status, holder: changes.accountHolderName, lastFour: changes.accountLastFour,
		ifsc: changes.ifscCode, reason: changes.rejectionReason, createdAt: changes.createdAt, reviewedAt: changes.reviewedAt })
		.from(changes).where(and(eq(changes.technicianId, profileId), eq(changes.kind, "bank"))).orderBy(desc(changes.createdAt));
	let lastFour: string | null = null;
	if (current) {
		try {
			const { decryptAccountNumber } = await import("./auth.ts");
			lastFour = decryptAccountNumber(current.account).slice(-4);
		} catch { /* Never expose ciphertext or plaintext if decryption fails. */ }
	}
	return { current: current ? { holder: current.holder, ifsc: current.ifsc, lastFour } : null, requests: rows };
}

export async function readIdentityChanges(profileId: string) {
	const changes = technicianProfileChangeRequests;
	return db.select({ id: changes.id, status: changes.status, isCurrent: changes.isCurrent, reason: changes.rejectionReason, createdAt: changes.createdAt, reviewedAt: changes.reviewedAt })
		.from(changes).where(and(eq(changes.technicianId, profileId), eq(changes.kind, "identity"))).orderBy(desc(changes.createdAt));
}

export async function readServiceRequests(profile: Owner["profile"]) {
	const r = technicianServiceRequests, c = serviceCategories, grants = technicianServiceCategories;
	const eligible = !profile.archivedAt && profile.verificationStatus === "approved" && profile.activeStatus === "active";
	const [history, categories, assigned, subcategoryServices] = await Promise.all([
		db.select({ id: r.id, name: c.name, status: r.status, reason: r.rejectionReason, createdAt: r.createdAt, reviewedAt: r.reviewedAt }).from(r).innerJoin(c, eq(c.id, r.categoryId)).where(eq(r.technicianId, profile.id)).orderBy(desc(r.createdAt), desc(r.id)),
		db.select({ id: c.id, name: c.name }).from(c).where(eq(c.isActive, true)).orderBy(c.name),
		db.select({ id: c.id, name: c.name, imageUrl: c.imageUrl, isEnabled: grants.isEnabled, disabledReason: grants.disabledReason }).from(grants).innerJoin(c, eq(c.id, grants.categoryId)).where(eq(grants.technicianId, profile.id)).orderBy(c.name, c.id),
		eligible ? listTechnicianSubcategoryServices(db, profile.id) : [],
	]);
	const pending = await db.select({ categoryId: r.categoryId }).from(r).where(and(eq(r.technicianId, profile.id), eq(r.status, "pending")));
	const unavailable = new Set([...assigned.map((x) => x.id), ...pending.map((x) => x.categoryId)]);
	return { history, assigned: profile.verificationStatus === "approved" ? assigned : [], eligible, subcategoryServices, available: categories.filter((c) => !unavailable.has(c.id)) };
}

export async function readProfilePage() {
	const { requireRole, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireRole("technician");
	const [profile] = await db.select({
		id: technicianProfiles.id, verificationStatus: technicianProfiles.verificationStatus,
		activeStatus: technicianProfiles.activeStatus, archivedAt: technicianProfiles.archivedAt,
	}).from(technicianProfiles).where(eq(technicianProfiles.userId, user.id)).limit(1);
	if (!profile) throw new AuthorizationError();
	const eligible = !profile.archivedAt && profile.verificationStatus === "approved" && profile.activeStatus === "active";
	return loadProfileSections(eligible, {
		profile: () => readProfile({ user, profile }),
		categories: () => readCategories(profile.id),
		bank: () => readBankChanges(profile.id),
		identities: () => readIdentityChanges(profile.id),
		services: () => readServiceRequests(profile),
	});
}

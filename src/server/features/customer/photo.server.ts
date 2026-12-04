import { and, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { customerProfiles, serviceCategories, subServiceCategories, technicianDocuments, technicianProfiles, users } from "../../../db/schema.ts";
import { AuthorizationError, requireAuthenticatedUser } from "../../auth/session.ts";
import { deleteIdentityDocument, requireCloudinaryConfig, uploadCustomerProfilePhoto } from "../../cloudinary.ts";
import { validateIdentityDocument } from "../technician/identityDocument.ts";
import { deliverTechnicianDocument, fetchPrivateCloudinaryDocument } from "../technician/documentDelivery.ts";

async function owner() {
	const user = await requireAuthenticatedUser();
	if (!user.roles.includes("customer") || user.roles.includes("admin") || user.roles.includes("technician")) throw new AuthorizationError();
	return user.id;
}
function ownAsset(id: string | null) {
	return id !== null && /^technosys\/customer-photos\/[a-z0-9-]+$/i.test(id);
}
type CleanupDependencies = {
	withLockedReferenceCheck: (id: string, removeIfUnreferenced: (referenced: boolean) => Promise<void>) => Promise<void>;
	remove: (id: string) => Promise<void>;
	logFailure: () => void;
};

/** Fail closed when the lock, reference lookup, or provider deletion fails. */
export async function cleanupUnreferencedCustomerPhoto(id: string | null, deps: CleanupDependencies) {
	if (!ownAsset(id)) return;
	try {
		await deps.withLockedReferenceCheck(id!, async (referenced) => {
			if (!referenced) await deps.remove(id!);
		});
	} catch {
		deps.logFailure();
	}
}

async function cleanup(userId: string, id: string | null) {
	await cleanupUnreferencedCustomerPhoto(id, {
		withLockedReferenceCheck: (publicId, visit) => db.transaction(async (tx) => {
			// The original COMMIT may still be in flight. Waiting on the same
			// user lock makes its outcome visible before checking the pointer.
			const [user] = await tx.select({ id: users.id }).from(users)
				.where(eq(users.id, userId)).for("update");
			if (!user) throw new Error("Customer no longer exists");
			const result = await tx.execute<{ referenced: boolean }>(sql`
				select (
					exists (select 1 from ${customerProfiles} where ${customerProfiles.profileImagePublicId} = ${publicId})
					or exists (select 1 from ${technicianProfiles} where ${technicianProfiles.profileImagePublicId} = ${publicId})
					or exists (select 1 from ${technicianDocuments} where ${technicianDocuments.cloudinaryPublicId} = ${publicId})
					or exists (select 1 from ${serviceCategories} where ${serviceCategories.imagePublicId} = ${publicId})
					or exists (select 1 from ${subServiceCategories} where ${subServiceCategories.imagePublicId} = ${publicId})
				) as referenced
			`);
			if (typeof result.rows[0]?.referenced !== "boolean") throw new Error("Reference lookup unavailable");
			// Keep the owner lock until the provider request completes.
			await visit(result.rows[0].referenced);
		}),
		remove: async (publicId) => deleteIdentityDocument(requireCloudinaryConfig(), publicId),
		logFailure: () => console.error("[Customer photo] private asset cleanup skipped or failed."),
	});
}

/** Upload first, commit the pointer, then delete the obsolete asset; compensate on failure. */
export async function replacePrivatePhoto<T extends { publicId: string }>(
	upload: () => Promise<T | undefined>,
	swap: (asset: T | undefined) => Promise<string | null>,
	clean: (id: string | null) => Promise<void>,
) {
	const asset = await upload();
	let previous: string | null;
	try {
		previous = await swap(asset);
	} catch (error) {
		if (asset) await clean(asset.publicId);
		throw error;
	}
	await clean(previous);
}

export async function changeCustomerPhoto(file: File | null) {
	const userId = await owner();
	await replacePrivatePhoto(async () => {
		if (!file) return undefined;
		const config = requireCloudinaryConfig();
		if (file.size > 5 * 1024 * 1024) throw new Error("Photo must be 5 MB or smaller.");
		const image = validateIdentityDocument({ bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, fileName: file.name });
		return uploadCustomerProfilePhoto({ config, ...image });
	}, async (uploaded) => db.transaction(async (tx) => {
			const [user] = await tx.select({ id: users.id }).from(users)
				.where(and(eq(users.id, userId), eq(users.accountType, "customer"))).for("update");
			if (!user) throw new Error("Customer account not found.");
			const [profile] = await tx.select({ id: customerProfiles.id, publicId: customerProfiles.profileImagePublicId })
				.from(customerProfiles).where(eq(customerProfiles.userId, userId)).limit(1);
			await tx.insert(customerProfiles).values({
				userId, profileImagePublicId: uploaded?.publicId ?? null, profileImageUrl: uploaded?.secureUrl ?? null,
			}).onConflictDoUpdate({ target: customerProfiles.userId, set: {
				profileImagePublicId: uploaded?.publicId ?? null, profileImageUrl: uploaded?.secureUrl ?? null, updatedAt: new Date(),
			} });
			return profile?.publicId ?? null;
		}), (id) => cleanup(userId, id));
}

export async function deliverCustomerPhoto() {
	return deliverCustomerPhotoWith({
		owner,
		find: async (userId) => {
			const [row] = await db.select({ publicId: customerProfiles.profileImagePublicId, url: customerProfiles.profileImageUrl })
				.from(customerProfiles).where(eq(customerProfiles.userId, userId)).limit(1);
			return row?.url ? { publicId: row.publicId, url: row.url } : undefined;
		},
		fetch: (metadata) => fetchPrivateCloudinaryDocument(metadata, "customer-photos"),
	});
}

export async function deliverCustomerPhotoWith(deps: {
	owner: () => Promise<string>;
	find: (userId: string) => Promise<{ publicId: string | null; url: string } | undefined>;
	fetch: (metadata: { publicId: string | null; url: string }) => Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string }>;
}) {
	let userId = "";
	return deliverTechnicianDocument("00000000-0000-4000-8000-000000000000", {
		authorize: async () => { userId = await deps.owner(); },
		find: async () => deps.find(userId),
		fetchDocument: deps.fetch,
	});
}

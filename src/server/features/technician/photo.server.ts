import { and, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { customerProfiles, serviceCategories, subServiceCategories, technicianDocuments, technicianProfiles, users } from "../../../db/schema.ts";
import { AuthenticationError, AuthorizationError } from "../../auth/session.ts";
import { assertSameOrigin, CsrfError } from "../../auth/csrf.ts";
import { deleteIdentityDocument, requireCloudinaryConfig, uploadTechnicianProfilePhoto } from "../../cloudinary.ts";
import { replacePrivatePhoto } from "../customer/photo.server.ts";
import { MAX_IDENTITY_DOCUMENT_BYTES, validateIdentityDocument } from "./identityDocument.ts";
import { readBoundedRequestBody } from "./registrationRequest.ts";
import { requireRegistrationCloudinary } from "./registration.ts";
import { requireTechnicianWritable } from "../../auth/guards.ts";

async function cleanup(userId: string, id: string | null) {
	if (!id || !/^technosys\/technician-photos\/[a-z0-9-]+$/i.test(id)) return;
	try {
		await db.transaction(async (tx) => {
			const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
			if (!owner) throw new Error("Owner unavailable");
			const result = await tx.execute<{ referenced: boolean }>(sql`
				select (
					exists (select 1 from ${customerProfiles} where ${customerProfiles.profileImagePublicId} = ${id})
					or exists (select 1 from ${technicianProfiles} where ${technicianProfiles.profileImagePublicId} = ${id})
					or exists (select 1 from ${technicianDocuments} where ${technicianDocuments.cloudinaryPublicId} = ${id})
					or exists (select 1 from ${serviceCategories} where ${serviceCategories.imagePublicId} = ${id})
					or exists (select 1 from ${subServiceCategories} where ${subServiceCategories.imagePublicId} = ${id})
				) as referenced
			`);
			if (result.rows[0]?.referenced === false) await deleteIdentityDocument(requireCloudinaryConfig(), id);
		});
	} catch {
		console.error("[Technician photo] private asset cleanup skipped or failed.");
	}
}

export async function handleTechnicianPhotoChange(request: Request, technicianId: string): Promise<Response> {
	const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
	try {
		assertSameOrigin(request);
		const user = await requireTechnicianWritable();
		const [owner] = await db.select({ id: technicianProfiles.id }).from(technicianProfiles)
			.where(and(eq(technicianProfiles.id, technicianId), eq(technicianProfiles.userId, user.id))).limit(1);
		if (!owner) throw new AuthorizationError();
		let file: File | null = null;
		if (request.method === "POST") {
			if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) throw new Error("Invalid photo request");
			const bytes = await readBoundedRequestBody(request, MAX_IDENTITY_DOCUMENT_BYTES + 64 * 1024);
			const form = await new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type")! }, body: new Uint8Array(bytes) }).formData();
			const value = form.get("photo");
			if (!(value instanceof File) || form.getAll("photo").length !== 1 || [...form.keys()].some((key) => key !== "photo") || value.size > MAX_IDENTITY_DOCUMENT_BYTES) throw new Error("Invalid photo");
			file = value;
		} else if (request.method !== "DELETE") throw new Error("Invalid method");
		await replacePrivatePhoto(async () => {
			if (!file) return undefined;
			const image = validateIdentityDocument({ bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, fileName: file.name });
			const config = await requireRegistrationCloudinary();
			return uploadTechnicianProfilePhoto({ config, ...image });
		}, async (asset) => db.transaction(async (tx) => {
			const [lockedUser] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, user.id), eq(users.accountType, "technician"))).for("update");
			if (!lockedUser) throw new AuthorizationError();
			const [profile] = await tx.select({ publicId: technicianProfiles.profileImagePublicId, activeStatus: technicianProfiles.activeStatus, archivedAt: technicianProfiles.archivedAt }).from(technicianProfiles)
				.where(and(eq(technicianProfiles.id, technicianId), eq(technicianProfiles.userId, user.id))).for("update");
			if (!profile || profile.archivedAt || profile.activeStatus === "suspended") throw new AuthorizationError();
			await tx.update(technicianProfiles).set({
				profileImagePublicId: asset?.publicId ?? null, profileImageUrl: asset?.secureUrl ?? null, updatedAt: new Date(),
			}).where(and(eq(technicianProfiles.id, technicianId), eq(technicianProfiles.userId, user.id)));
			return profile.publicId;
		}), (id) => cleanup(user.id, id));
		return Response.json({ success: true }, { headers });
	} catch (error) {
		const status = error instanceof AuthenticationError ? 401
			: error instanceof AuthorizationError || error instanceof CsrfError ? 403 : 400;
		return Response.json({ error: "Unable to change the photo." }, { status, headers });
	}
}

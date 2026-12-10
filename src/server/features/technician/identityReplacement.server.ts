import { and, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import {
  technicianDocuments,
  technicianProfileChangeRequests as changes,
  technicianProfiles,
  users,
} from "../../../db/schema.ts";
import { assertSameOrigin, CsrfError } from "../../auth/csrf.ts";
import {
  AuthenticationError,
  AuthorizationError,
  requireRole,
} from "../../auth/session.ts";
import {
  deleteIdentityDocument,
  uploadIdentityDocument,
} from "../../cloudinary.ts";
import {
  deliverTechnicianDocument,
  fetchPrivateCloudinaryDocument,
} from "./documentDelivery.ts";
import {
  MAX_IDENTITY_DOCUMENT_BYTES,
  validateIdentityDocument,
} from "./identityDocument.ts";
import { requireRegistrationCloudinary } from "./registration.ts";
import { readBoundedRequestBody } from "./registrationRequest.ts";
import { requireTechnicianWritable } from "../../auth/guards.ts";

async function cleanupCandidate(ownerId: string, publicId: string) {
  if (!/^technosys\/technician-documents\/[a-z0-9-]+$/i.test(publicId)) return;
  try {
    await db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, ownerId))
        .for("update");
      if (!owner) throw new Error("Owner unavailable");
      const result = await tx.execute<{ referenced: boolean }>(sql`select (
				exists (select 1 from ${changes} where ${changes.documentPublicId} = ${publicId})
				or exists (select 1 from ${technicianDocuments} where ${technicianDocuments.cloudinaryPublicId} = ${publicId})
			) as referenced`);
      if (result.rows[0]?.referenced === false)
        await deleteIdentityDocument(
          await requireRegistrationCloudinary(),
          publicId,
        );
    });
  } catch {
    console.error(
      "[Technician identity replacement] asset cleanup skipped or failed.",
    );
  }
}

export async function handleIdentityReplacement(request: Request) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  try {
    assertSameOrigin(request);
    const user = await requireTechnicianWritable();
    if (
      !request.headers
        .get("content-type")
        ?.toLowerCase()
        .startsWith("multipart/form-data")
    )
      throw new Error("Invalid form");
    const bytes = await readBoundedRequestBody(
      request,
      MAX_IDENTITY_DOCUMENT_BYTES + 64 * 1024,
    );
    const form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type")! },
      body: new Uint8Array(bytes),
    }).formData();
    const file = form.get("document");
    if (
      !(file instanceof File) ||
      form.getAll("document").length !== 1 ||
      [...form.keys()].some((key) => key !== "document") ||
      file.size > MAX_IDENTITY_DOCUMENT_BYTES
    )
      throw new Error("Invalid document");
    const image = validateIdentityDocument({
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type,
      fileName: file.name,
    });
    const [profile] = await db
      .select({ id: technicianProfiles.id })
      .from(technicianProfiles)
      .where(eq(technicianProfiles.userId, user.id))
      .limit(1);
    if (!profile) throw new AuthorizationError();
    const config = await requireRegistrationCloudinary();
    const asset = await uploadIdentityDocument({ config, ...image });
    try {
      await db.transaction(async (tx) => {
        const [owner] = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.id, user.id),
              eq(users.accountType, "technician"),
              eq(users.isActive, true),
            ),
          )
          .for("update");
        if (!owner) throw new AuthorizationError();
        const [current] = await tx
          .select({
            id: technicianProfiles.id,
            activeStatus: technicianProfiles.activeStatus,
            archivedAt: technicianProfiles.archivedAt,
          })
          .from(technicianProfiles)
          .where(
            and(
              eq(technicianProfiles.id, profile.id),
              eq(technicianProfiles.userId, user.id),
            ),
          )
          .for("update");
        if (
          !current ||
          current.archivedAt ||
          current.activeStatus === "suspended"
        )
          throw new AuthorizationError();
        await tx
          .insert(changes)
          .values({
            technicianId: current.id,
            kind: "identity",
            documentUrl: asset.secureUrl,
            documentPublicId: asset.publicId,
          });
      });
    } catch (error) {
      await cleanupCandidate(user.id, asset.publicId);
      throw error;
    }
    return Response.json({ success: true }, { headers });
  } catch (error) {
    const status =
      error instanceof AuthenticationError
        ? 401
        : error instanceof AuthorizationError || error instanceof CsrfError
          ? 403
          : 400;
    return Response.json(
      {
        error:
          "Unable to submit identity replacement. Check the file and whether a request is already pending.",
      },
      { status, headers },
    );
  }
}

export async function deliverIdentityReplacement(id: string) {
  return deliverTechnicianDocument(id, {
    authorize: () => requireRole("admin"),
    find: async (candidateId) => {
      const [row] = await db
        .select({
          publicId: changes.documentPublicId,
          url: changes.documentUrl,
        })
        .from(changes)
        .where(and(eq(changes.id, candidateId), eq(changes.kind, "identity")))
        .limit(1);
      return row?.url ? { publicId: row.publicId, url: row.url } : undefined;
    },
    fetchDocument: (metadata) => fetchPrivateCloudinaryDocument(metadata),
  });
}

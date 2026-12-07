import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/technician-identity-replacements/$changeId")({
	server: { handlers: { GET: async ({ params }) => {
		const { deliverIdentityReplacement } = await import("#/server/features/technician/identityReplacement.server");
		return deliverIdentityReplacement(params.changeId);
	} } },
});

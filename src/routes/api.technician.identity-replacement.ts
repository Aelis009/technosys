import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/technician/identity-replacement")({
	server: { handlers: { POST: async ({ request }) => {
		const { handleIdentityReplacement } = await import("#/server/features/technician/identityReplacement.server");
		return handleIdentityReplacement(request);
	} } },
});

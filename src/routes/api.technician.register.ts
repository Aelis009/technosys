import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/technician/register")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const { handleTechnicianRegistrationRequest } = await import(
					"#/server/features/technician/registrationRequest"
				);
				return handleTechnicianRegistrationRequest(request);
			},
		},
	},
});

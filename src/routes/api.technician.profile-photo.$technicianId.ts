import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute(
	"/api/technician/profile-photo/$technicianId",
)({
	server: {
		handlers: {
			GET: async ({ params }) => {
				const { deliverTechnicianProfilePhoto } = await import(
					"#/server/features/technician/documentDelivery"
				);
				return deliverTechnicianProfilePhoto(params.technicianId);
			},
			POST: async ({ request, params }) => {
				const { handleTechnicianPhotoChange } = await import("#/server/features/technician/photo.server");
				return handleTechnicianPhotoChange(request, params.technicianId);
			},
			DELETE: async ({ request, params }) => {
				const { handleTechnicianPhotoChange } = await import("#/server/features/technician/photo.server");
				return handleTechnicianPhotoChange(request, params.technicianId);
			},
		},
	},
});

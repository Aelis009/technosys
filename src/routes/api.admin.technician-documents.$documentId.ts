import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute(
	"/api/admin/technician-documents/$documentId",
)({
	server: {
		handlers: {
			GET: async ({ params }) => {
				const { deliverTechnicianDocument } = await import(
					"#/server/features/technician/documentDelivery"
				);
				return deliverTechnicianDocument(params.documentId);
			},
		},
	},
});

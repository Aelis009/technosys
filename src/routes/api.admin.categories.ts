import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/categories")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const { handleAdminCategoryMutation } = await import(
					"#/server/features/service-categories/admin-request.server"
				);
				return handleAdminCategoryMutation(request);
			},
		},
	},
});

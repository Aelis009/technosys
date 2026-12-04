import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/customer/profile-photo")({
	server: { handlers: { GET: async () => {
		const { deliverCustomerPhoto } = await import("#/server/features/customer/photo.server");
		return deliverCustomerPhoto();
	} } },
});

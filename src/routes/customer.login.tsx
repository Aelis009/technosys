import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { AuthPageCard } from "#/features/auth/AuthPageCard";
import { CustomerLoginForm } from "#/features/auth/CustomerLoginForm";

export const Route = createFileRoute("/customer/login")({
	validateSearch: z.object({
		category: z.guid().optional().catch(undefined),
		service: z.guid().optional().catch(undefined),
	}),
	component: CustomerLogin,
});

function CustomerLogin() {
	const { category, service } = Route.useSearch();
	return (
		<PublicLayout>
			<AuthPageCard
				title="Customer login or signup"
				description="Use your mobile number to sign in or create an account."
			>
				<CustomerLoginForm booking={category && service ? { category, service } : undefined} />
			</AuthPageCard>
		</PublicLayout>
	);
}

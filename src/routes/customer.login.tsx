import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { AuthPageCard } from "#/features/auth/AuthPageCard";
import { CustomerLoginForm } from "#/features/auth/CustomerLoginForm";
import { redirectSignedInUser } from "#/features/auth/redirectSignedInUser";

export const Route = createFileRoute("/customer/login")({
	validateSearch: z.object({
		category: z.guid().optional().catch(undefined),
		service: z.guid().optional().catch(undefined),
	}),
	beforeLoad: ({ context, search }) =>
		redirectSignedInUser(context.auth, search),
	component: CustomerLogin,
});

function CustomerLogin() {
	return (
		<PublicLayout>
			<AuthPageCard
				title="Customer login or signup"
				description="Use your mobile number to sign in or create an account."
			>
				<CustomerLoginForm />
			</AuthPageCard>
		</PublicLayout>
	);
}

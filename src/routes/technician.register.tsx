import { Await, createFileRoute, Link } from "@tanstack/react-router";
import { Suspense } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { LoadingSpinner } from "#/components/ui/LoadingSpinner";
import { AuthPageCard } from "#/features/auth/AuthPageCard";
import { redirectSignedInCustomer } from "#/features/auth/redirectSignedInCustomer";
import { TechnicianRegistrationForm } from "#/features/auth/TechnicianRegistrationForm";
import { serviceCategoriesQuery } from "#/features/landing/catalog-queries";
import { getTechnicianRegistrationAvailability } from "#/server/features/technician/availability";

export const Route = createFileRoute("/technician/register")({
	beforeLoad: ({ context }) => redirectSignedInCustomer(context.auth),
	loader: ({ context, abortController }) => ({
		registration: Promise.all([
			getTechnicianRegistrationAvailability({
				signal: abortController.signal,
			}).catch(() => ({ available: false })),
			context.queryClient
				.fetchQuery({ ...serviceCategoriesQuery, staleTime: 30_000 })
				.catch(() => ({ ok: false as const })),
		]),
	}),
	component: RegistrationPage,
});

function RegistrationPage() {
	const { registration } = Route.useLoaderData();
	return (
		<PublicLayout>
			<Suspense
				fallback={
					<AuthPageCard title="Technician registration">
						<LoadingSpinner centered label="Loading registration…" />
					</AuthPageCard>
				}
			>
				<Await promise={registration}>
					{([{ available }, catalog]) =>
						available && catalog.ok && catalog.categories.length ? (
							<TechnicianRegistrationForm categories={catalog.categories} />
						) : (
							<AuthPageCard title="Technician registration">
								<p>
									{available
										? "Service categories are unavailable. Please try again later."
										: "Technician registration · Coming soon"}
								</p>
								<Link
									to="/technician/login"
									className="text-brand-700 underline"
								>
									Sign in as technician
								</Link>
							</AuthPageCard>
						)
					}
				</Await>
			</Suspense>
		</PublicLayout>
	);
}

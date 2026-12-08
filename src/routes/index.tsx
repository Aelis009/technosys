import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { getStaffHome } from "#/features/auth/staffHome";
import { LandingPage } from "#/features/landing/LandingPage";
import { getPublicServiceCategories } from "#/server/features/service-categories/public";

export const Route = createFileRoute("/")({
	beforeLoad: ({ context: { auth } }) => {
		if (auth.status !== "authenticated") return;
		const home = getStaffHome(
			auth.user.roles,
			auth.canAccessTechnicianDashboard,
		);
		if (home) throw redirect({ to: home, replace: true });
	},
	validateSearch: z.object({
		category: z.guid().optional().catch(undefined),
		service: z.guid().optional().catch(undefined),
		address: z.guid().optional().catch(undefined),
		book: z.boolean().optional().catch(undefined),
	}),
	head: () => ({
		meta: [
			{ title: "Technosys | Home Service Categories" },
			{
				name: "description",
				content:
					"Explore home services and request an available technician in your area.",
			},
		],
	}),
	loader: () => ({
		categories: getPublicServiceCategories().catch(() => ({
			ok: false as const,
		})),
	}),
	component: Home,
});

function Home() {
	return <LandingPage categories={Route.useLoaderData().categories} />;
}

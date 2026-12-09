import { TanStackDevtools } from "@tanstack/react-devtools";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Scripts, useRouter } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import type { ReactNode } from "react";

import { LiveUpdates } from "#/features/live/LiveUpdates";
import { type AuthState, getAuthState } from "#/server/auth/state";
import appCss from "../styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
	beforeLoad: async () => ({
		auth: await getAuthState().catch(
			(): AuthState => ({ status: "unavailable" }),
		),
	}),
	headers: () => ({ "Cache-Control": "private, no-store" }),
	head: () => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			{
				title: "Technosys – Service Management System",
			},
		],
		links: [
			{ rel: "icon", type: "image/png", href: "/Brandlogo.png" },
			{
				rel: "stylesheet",
				href: appCss,
			},
		],
	}),
	shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
	const { queryClient } = useRouter().options.context;
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body className="min-h-dvh bg-slate-50 text-slate-900">
				<QueryClientProvider client={queryClient}>
					<LiveUpdates>{children}</LiveUpdates>
				</QueryClientProvider>
				<TanStackDevtools
					config={{
						position: "bottom-right",
					}}
					plugins={[
						{
							name: "Tanstack Router",
							render: <TanStackRouterDevtoolsPanel />,
						},
					]}
				/>
				<Scripts />
			</body>
		</html>
	);
}

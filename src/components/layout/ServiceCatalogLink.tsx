import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function ServiceCatalogLink({
	children,
	className,
	onNavigate,
	current,
}: {
	children: ReactNode;
	className: string;
	onNavigate?: () => void;
	current?: boolean;
}) {
	const onLandingPage = useLocation({
		select: ({ pathname }) => pathname === "/",
	});
	return (
		<Link
			to="/"
			search={onLandingPage ? true : {}}
			hash="services"
			preload={false}
			className={className}
			aria-current={current ? "location" : undefined}
			onClick={(event) => {
				if (
					event.defaultPrevented ||
					event.button !== 0 ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				)
					return;

				onNavigate?.();
				if (!onLandingPage || window.location.hash !== "#services") return;

				// Reusing the current fragment can trigger restoration of the old scroll position.
				event.preventDefault();
				document.getElementById("services")?.scrollIntoView();
			}}
		>
			{children}
		</Link>
	);
}

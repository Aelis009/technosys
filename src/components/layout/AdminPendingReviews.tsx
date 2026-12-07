import { Link, useLocation } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { PendingReviewCounts } from "#/server/features/admin/pending-reviews.server";

const technicianSearch = { search: "", category: "", page: 1 };

export function AdminPendingReviews({
	counts,
}: {
	counts?: PendingReviewCounts | null;
}) {
	const location = useLocation();
	const [openedAt, setOpenedAt] = useState<string | null>(null);
	const open = openedAt === location.href;
	const panelId = useId();
	const trigger = useRef<HTMLButtonElement>(null);
	const total = counts
		? Object.values(counts).reduce((sum, count) => sum + count, 0)
		: 0;
	const rows = [
		{ key: "applications", label: "Technician applications" },
		{ key: "services", label: "Additional service requests" },
		{ key: "identity", label: "Identity replacements" },
		{ key: "bank", label: "Bank replacements" },
	] as const;

	return (
		<fieldset
			aria-label="Review notifications"
			className="relative min-w-0 shrink-0"
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget))
					setOpenedAt(null);
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape" && open) {
					event.preventDefault();
					setOpenedAt(null);
					trigger.current?.focus();
				}
			}}
		>
			<button
				ref={trigger}
				type="button"
				aria-label={counts ? `Pending reviews: ${total}` : "Pending reviews"}
				aria-expanded={open}
				aria-controls={panelId}
				onClick={() => setOpenedAt(open ? null : location.href)}
				className="relative grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
			>
				<Bell aria-hidden="true" className="size-5" />
				{total > 0 && (
					<span
						aria-hidden="true"
						className="absolute -right-1 -top-1 min-w-5 rounded-full bg-brand-700 px-1 text-center text-[11px] font-bold text-white"
					>
						{total > 99 ? "99+" : total}
					</span>
				)}
			</button>
			{open && (
				<section
					id={panelId}
					aria-label="Pending reviews"
					className="fixed inset-x-3 top-[4.25rem] rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80"
				>
					<div className="border-b border-slate-100 px-4 py-3">
						<h2 className="font-semibold text-slate-950">Pending reviews</h2>
						<p className="mt-1 text-xs text-slate-600">
							{!counts
								? "Counts unavailable. You can still open the review queues."
								: total
									? `${total} awaiting a decision`
									: "No pending reviews."}
						</p>
					</div>
					<ul className="space-y-1 p-2">
						{rows.map(({ key, label }) => {
							const content = (
								<>
									<span>{label}</span>
									<span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
										{counts?.[key] ?? "—"}
									</span>
								</>
							);
							const props = {
								className:
									"flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-800 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600",
								onClick: () => setOpenedAt(null),
							};
							return (
								<li key={key}>
									{key === "services" ? (
										<Link
											{...props}
											to="/admin/technicians/service-requests"
											search={{ status: "pending" }}
										>
											{content}
										</Link>
									) : (
										<Link
											{...props}
											to="/admin/technicians"
											search={{
												...technicianSearch,
												status: key === "applications" ? "pending" : "changes",
											}}
										>
											{content}
										</Link>
									)}
								</li>
							);
						})}
					</ul>
				</section>
			)}
		</fieldset>
	);
}

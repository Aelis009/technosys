import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowRight, Check, Clock3, LockKeyhole, ShieldCheck } from "lucide-react";
import { useEffect } from "react";
import { getTechnicianNavItems, isTechnicianPending } from "#/components/layout/navigation";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { useLiveAccount } from "#/features/live/account-query";
import { formatIndiaDate } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";

function ReviewIllustration() {
	return (
		<svg aria-hidden="true" viewBox="0 0 320 260" className="w-40 shrink-0 sm:w-52 md:w-64 lg:w-80">
			<circle cx="160" cy="130" r="116" fill="#dbeafe" />
			<circle cx="160" cy="130" r="105" fill="none" stroke="#93c5fd" strokeDasharray="4 7" />
			<g transform="rotate(-9 150 130)">
				<rect x="69" y="58" width="158" height="161" rx="18" fill="#93c5fd" opacity=".5" />
				<rect x="69" y="50" width="158" height="161" rx="18" fill="white" stroke="#60a5fa" strokeWidth="2" />
				<path d="M69 86V68a18 18 0 0 1 18-18h122a18 18 0 0 1 18 18v18Z" fill="#1d4ed8" />
				<rect x="123" y="62" width="50" height="9" rx="4.5" fill="#bfdbfe" />
				<rect x="88" y="102" width="55" height="58" rx="10" fill="#dbeafe" />
				<circle cx="115.5" cy="122" r="11" fill="#2563eb" />
				<path d="M96 153a19.5 17 0 0 1 39 0Z" fill="#2563eb" />
				<path d="M160 113h46m-46 16h34m-34 16h22M92 182h82" stroke="#93c5fd" strokeWidth="7" strokeLinecap="round" />
			</g>
			<circle cx="222" cy="182" r="49" fill="#1e40af" opacity=".12" />
			<circle cx="222" cy="176" r="46" fill="#fbbf24" stroke="white" strokeWidth="5" />
			<circle cx="222" cy="176" r="34" fill="#fffbeb" />
			<path d="M222 154v22l14 9" stroke="#1e3a8a" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
			<path d="M260 61v20m-10-10h20M43 163v14m-7-7h14" stroke="#3b82f6" strokeWidth="4" strokeLinecap="round" />
			<circle cx="56" cy="88" r="5" fill="#fbbf24" />
		</svg>
	);
}

function PendingVerification({ section, submitted }: { section?: string; submitted: Date }) {
	const stages = [
		{ title: "Application submitted", detail: formatIndiaDate(submitted), icon: Check, style: "bg-emerald-100 text-emerald-800" },
		{ title: "Under review", detail: "In progress", icon: Clock3, style: "bg-amber-100 text-amber-800" },
		{ title: "Workspace access", detail: "After approval", icon: ShieldCheck, style: "bg-slate-100 text-slate-500" },
	];
	return (
		<section className="mx-auto max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm sm:mt-6 lg:mt-12">
			<div className="flex flex-col-reverse items-center gap-4 bg-linear-to-br from-white via-brand-50/50 to-blue-100/80 px-6 py-7 text-center md:flex-row md:justify-between md:gap-8 md:p-10 md:text-left lg:p-14">
				<div className="max-w-lg">
					<p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-brand-700">
						<LockKeyhole aria-hidden="true" className="size-4" />
						{section ?? "Technician application"}
					</p>
					<h1 className="mt-3 text-balance text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl lg:text-[2.75rem] lg:leading-tight">
						Account verification is pending
					</h1>
					<p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base">
						Our team is reviewing your registration and identity proof. You can view your profile now. Once approved, you can edit your details and start using your workspace.
					</p>
					<Link to="/technician/profile" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700">
						View profile <ArrowRight aria-hidden="true" className="size-4" />
					</Link>
				</div>
				<ReviewIllustration />
			</div>
			<ol aria-label="Application progress" className="grid gap-5 border-t border-slate-200 p-6 sm:grid-cols-3 sm:gap-3 sm:p-8 lg:px-14">
				{stages.map(({ title, detail, icon: Icon, style }, index) => (
					<li key={title} aria-current={index === 1 ? "step" : undefined} className="flex items-center gap-3">
						<span className={`grid size-10 shrink-0 place-items-center rounded-full ${style}`}>
							<Icon aria-hidden="true" className="size-5" />
						</span>
						<div>
							<p className="text-sm font-semibold text-slate-900">{title}</p>
							<p className="mt-0.5 text-xs text-slate-600">{detail}</p>
						</div>
					</li>
				))}
			</ol>
		</section>
	);
}

export function TechnicianStatus() {
	const entry = getRouteEntry(useLiveAccount());
	const pathname = useLocation({ select: (location) => location.pathname });
	const router = useRouter();
	const approved = entry.status === "authenticated" && entry.eligible;
	useEffect(() => {
		// Rerun the selected section's guard and loader when live approval arrives.
		if (approved) void router.invalidate();
	}, [approved, router]);

	if (entry.status !== "authenticated" || !entry.user.roles.includes("technician")) {
		return (
			<PublicLayout>
				<p role="alert">{entry.status === "unavailable" ? "Session unavailable. Please try again later." : "You do not have permission to view this page."}</p>
			</PublicLayout>
		);
	}
	const { profile } = entry;
	const user = {
		...entry.user,
		technicianStatus: profile,
		profileImageUrl: profile?.hasPhoto ? `/api/technician/profile-photo/${profile.id}` : null,
	};
	const section = getTechnicianNavItems(user).find((item) => item.to === pathname);
	return (
		<TechnicianLayout user={user}>
			{profile && isTechnicianPending(profile) ? (
				<PendingVerification section={section?.label} submitted={profile.createdAt} />
			) : (
				<section className="mx-auto mt-6 max-w-xl space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
					<h1 className="text-2xl font-bold">Technician status</h1>
					{profile ? (
						<>
							<p>Verification: {profile.verificationStatus}</p>
							<p>Account status: {profile.activeStatus}</p>
							{entry.eligible && <Link to="/technician/dashboard" className="font-semibold text-brand-700 underline">Open dashboard</Link>}
							{profile.activeStatus === "suspended" && profile.suspensionReason && <p>Suspension reason: {profile.suspensionReason}</p>}
							{profile.verificationReason && <p>Reason: {profile.verificationReason}</p>}
						</>
					) : <p>Profile unavailable. Please contact support.</p>}
				</section>
			)}
		</TechnicianLayout>
	);
}

import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { BankChangeReview } from "#/features/admin/technicians/BankChangeReview";
import { IdentityChangeReview } from "#/features/admin/technicians/IdentityChangeReview";
import { IdentityThumbnail } from "#/features/admin/technicians/IdentityThumbnail";
import { ServiceRequestReview } from "#/features/admin/technicians/ServiceRequestReview";
import { TechnicianControlHistory, TechnicianControls } from "#/features/admin/technicians/TechnicianControls";
import { adminTechnicianDetailQuery } from "#/features/admin/admin-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { formatIndiaDate } from "#/lib/india-date";
import { getRouteEntry } from "#/server/auth/state";
import {
	listSchema,
	reviewTechnicianRequest,
} from "#/server/features/admin/technicians";

export const Route = createFileRoute("/admin/technicians_/$technicianId")({
	validateSearch: (search) => listSchema.parse(search),
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loader: ({ context, params }) => {
		const scope = accountScope(context.auth);
		return scope && context.entry.status === "authenticated" && context.entry.user.roles.includes("admin")
			&& technicianIdPattern.test(params.technicianId)
			? context.queryClient.fetchQuery(adminTechnicianDetailQuery(scope, params.technicianId))
			: null;
	},
	component: TechnicianRequestDetail,
});

const technicianIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function TechnicianRequestDetail() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const { technicianId } = Route.useParams();
	const scope = useAccountScope();
	const { data, refetch } = useQuery({
		...adminTechnicianDetailQuery(scope ?? "signed-out", technicianId),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("admin") && technicianIdPattern.test(technicianId)),
	});
	const [request, bankChanges, identityChanges, serviceHistory, controlHistory] = data ?? [null, [], [], [], []];
	const currentIdentity = identityChanges.find(
		(change) => change.status === "approved" && change.isCurrent,
	);
	const displayedIdentityDocuments = currentIdentity
		? [{
				id: currentIdentity.id,
				type: "identity",
				status: currentIdentity.status,
				url: `/api/admin/technician-identity-replacements/${currentIdentity.id}`,
			}]
		: (request?.documents ?? []).map((document) => ({
				...document,
				url: `/api/admin/technician-documents/${document.id}`,
			}));
	const search = Route.useSearch();
	const refresh = async () => { await refetch(); };
	const [reason, setReason] = useState("");
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState<"approved" | "rejected" | null>(null);
	const { toast, notify, dismissToast } = useToast();
	if (entry.status !== "authenticated" || !entry.user.roles.includes("admin"))
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);
	const query = new URLSearchParams({
		...search,
		page: String(search.page),
	}).toString();
	async function review(decision: "approved" | "rejected") {
		if (!request || busy) return;
		if (decision === "rejected" && !reason.trim()) {
			setMessage("Enter a rejection reason.");
			return;
		}
		setBusy(decision);
		setMessage("");
		try {
			const result = await reviewTechnicianRequest({
				data: { id: request.id, decision, reason },
			});
			if (result.success) notify("success", `Application ${decision}.`);
			else setMessage("This application is no longer pending or is missing identity proof.");
			try {
				await refresh();
			} catch {
				setMessage(result.success ? "Review completed. Refresh the page to update the request." : "The page could not be refreshed. Reload the page.");
			}
		} catch {
			notify("error", "Unable to review this application. Please try again.");
		} finally {
			setBusy(null);
		}
	}
	return (
		<AdminLayout user={entry.user} pageTitle="Technician details">
			<Toast message={toast} onDismiss={dismissToast} />
			<a
				href={`/admin/technicians?${query}`}
				className="mb-5 inline-flex items-center gap-2 font-semibold text-brand-700 underline"
			>
				<ArrowLeft aria-hidden="true" size={16} /> Back to requests
			</a>
			{!request ? (
				<p role="alert">Technician request not found.</p>
			) : (
				<div className="space-y-5">
					<header className="flex min-w-0 flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-5">
						{request.hasPhoto ? <img src={`/api/technician/profile-photo/${request.id}`} alt="" className="h-16 w-16 rounded-full object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-xl font-bold text-brand-700">{(request.name || "?").slice(0, 1).toUpperCase()}</span>}
						<div className="min-w-0 flex-1 break-words"><h1 className="text-xl font-bold">{request.name || "Unnamed"}</h1><p className="text-sm text-slate-600">Application: <span className="capitalize">{request.status}</span> · Account: <span className="capitalize">{request.archivedAt ? "archived" : request.activeStatus}</span></p>
							{request.reason && <p className="mt-1 text-sm">Application reason: {request.reason}</p>}
						</div>
						{request.status === "pending" && <div className="w-full border-t border-slate-100 pt-4">
							<label htmlFor="reason" className="text-sm font-medium">Rejection reason (required when rejecting)</label>
							<textarea id="reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
							<div className="mt-3 flex flex-wrap gap-2">
								<button type="button" disabled={busy !== null || request.documents.length === 0} aria-busy={busy === "approved" || undefined} onClick={() => void review("approved")} className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy === "approved" ? "Approving…" : "Approve application"}</button>
								<button type="button" disabled={busy !== null} aria-busy={busy === "rejected" || undefined} onClick={() => void review("rejected")} className="rounded-lg border border-red-700 px-4 py-2 font-semibold text-red-700 disabled:opacity-50">{busy === "rejected" ? "Rejecting…" : "Reject application"}</button>
							</div>
							{request.documents.length === 0 && <p className="mt-2 text-sm text-slate-600">Identity proof is required to approve.</p>}
						</div>}
						{message && <output className="block w-full">{message}</output>}
					</header>
					<div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
						<section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5">
							<h2 className="mb-4 text-lg font-bold">Account details</h2>
							<dl className="grid gap-4 sm:grid-cols-2">
								{[
									["Email", request.email],
									["Phone", request.mobile],
									["Date of birth", request.dateOfBirth],
									["Gender", request.gender],
									[
										"Address",
										request.address
											? [
													request.address.addressLine,
													request.address.area &&
													!request.address.addressLine
														.split(",")
														.some(
															(part) =>
																part.trim().toLowerCase() ===
																request.address?.area?.trim().toLowerCase(),
														)
														? request.address.area
														: null,
													request.address.city,
													request.address.state,
													request.address.pincode,
												]
													.filter(Boolean)
													.join(", ")
											: null,
									],
									["Applied", formatIndiaDate(request.createdAt)],
									["Account holder", request.bank?.accountHolderName],
									["IFSC", request.bank?.ifscCode],
								].map(([label, value]) => (
									<div key={label} className="min-w-0 break-words">
										<dt className="text-sm text-slate-500">{label}</dt>
										<dd className="font-medium">{value || "—"}</dd>
									</div>
								))}
							</dl>
							{request.location && (
								<p className="mt-4 text-sm">
									Pinned location: {request.location.latitude},{" "}
									{request.location.longitude}{" "}
									<a
										className="font-semibold text-brand-700 underline"
										href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(request.location.latitude)}&mlon=${encodeURIComponent(request.location.longitude)}#map=17/${encodeURIComponent(request.location.latitude)}/${encodeURIComponent(request.location.longitude)}`}
										target="_blank"
										rel="noreferrer"
									>
										View on OpenStreetMap
									</a>
								</p>
							)}
						</section>
						<TechnicianControls technicianId={request.id} technicianName={request.name || "Unnamed"} status={request.status} activeStatus={request.activeStatus} suspensionReason={request.suspensionReason} archivedAt={request.archivedAt} archiveReason={request.archiveReason} grants={request.grants} history={controlHistory} refresh={refresh} notify={notify} />
					</div>
					<div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
						<div className="min-w-0 space-y-5">
						<ServiceRequestReview technicianId={request.id} assignments={request.categories} history={serviceHistory} refresh={refresh} notify={notify} />
						<section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5">
							<h2 className="mb-3 text-lg font-bold">Bank replacement requests</h2>
							{bankChanges.length ? <ul className="space-y-3">{[...bankChanges].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")).map((change) => <BankChangeReview key={change.id} change={change}
								refresh={refresh}
								notify={notify} />)}</ul> : <p className="text-sm text-slate-600">No bank replacements.</p>}
						</section>
						<TechnicianControlHistory history={controlHistory} />
						</div>
						<div className="min-w-0 space-y-5">
						<section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5">
							<h2 className="mb-3 text-lg font-bold">Identity documents</h2>
							{currentIdentity && <p className="mb-3 text-sm text-slate-600">Showing the current approved identity proof.</p>}
							{displayedIdentityDocuments.length ? (
								<ul className="space-y-3">
									{displayedIdentityDocuments.map((document) => (
										<li key={document.id}>
											<p className="mb-2 capitalize text-slate-600">{document.type} · {document.status}</p>
											<IdentityThumbnail url={document.url} label={`${document.type} submitted for identity review`} />
										</li>
									))}
								</ul>
							) : (
								<p className="text-sm text-slate-600">No identity documents available.</p>
							)}
						</section>
						<section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5">
							<h2 className="mb-3 text-lg font-bold">Identity replacement requests</h2>
							{identityChanges.length ? <ul className="space-y-3">{[...identityChanges].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")).map((change) => <IdentityChangeReview key={change.id} change={change}
								refresh={refresh}
								notify={notify} />)}</ul> : <p className="text-sm text-slate-600">No identity replacements.</p>}
						</section>
						</div>
					</div>
				</div>
			)}
		</AdminLayout>
	);
}

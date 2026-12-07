import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { getTechnicianServiceHistory, reviewServiceRequest } from "#/server/features/technician/service-requests";

type History = Awaited<ReturnType<typeof getTechnicianServiceHistory>>;
function RequestItem({ item, technicianId, refresh, notify }: { item: History[number]; technicianId: string; refresh: () => Promise<void>; notify: (type: "success" | "error", message: string) => void }) {
	const [reason, setReason] = useState("");
	const [validation, setValidation] = useState("");
	const [busy, setBusy] = useState<"approved" | "rejected" | null>(null);
	async function review(decision: "approved" | "rejected") {
		if (decision === "rejected" && !reason.trim()) { setValidation("Enter a rejection reason."); return; }
		setValidation(""); setBusy(decision);
		try {
			const result = await reviewServiceRequest({ data: { technicianId, requestId: item.id, decision, reason } });
			notify(result.success ? "success" : "error", result.success ? `Service request ${decision}.` : "Request is stale or no longer eligible.");
			await refresh().catch(() => notify("error", result.success
				? "Service request reviewed, but the page could not be refreshed. Reload the page."
				: "The page could not be refreshed. Reload the page."));
		} catch { notify("error", "Unable to review the service request."); }
		finally { setBusy(null); }
	}
	return <li id={`service-request-${item.id}`} className="space-y-2 rounded-lg border border-slate-200 p-3">
		<p>{item.name} — <span className="capitalize">{item.status}</span> · {new Date(item.createdAt).toLocaleDateString()}</p>
		{item.reason && <p className="text-sm">Reason: {item.reason}</p>}
		{item.reviewedAt && <p className="text-sm text-slate-600">Reviewed {new Date(item.reviewedAt).toLocaleString()} by {item.reviewedBy}</p>}
		{item.status === "pending" && <div className="space-y-2">
			<label className="block text-sm">Rejection reason
				<textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} disabled={busy !== null} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
			</label>
			{validation && <p role="alert" className="text-sm text-red-700">{validation}</p>}
			<div className="flex flex-wrap gap-2"><Button isLoading={busy === "approved"} disabled={busy === "rejected"} onClick={() => void review("approved")}>Approve</Button><Button variant="outline" isLoading={busy === "rejected"} disabled={busy === "approved"} onClick={() => void review("rejected")}>Reject</Button></div>
		</div>}
	</li>;
}
export function ServiceRequestReview({ technicianId, assignments, history, refresh, notify }: { technicianId: string; assignments: string[]; history: History; refresh: () => Promise<void>; notify: (type: "success" | "error", message: string) => void }) {
	return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6"><h2 className="text-lg font-bold">Services</h2><p>Assigned: {assignments.join(", ") || "None"}</p><h3 className="font-semibold">Request history</h3>{history.length ? <ul className="space-y-3">{history.map((item) => <RequestItem key={item.id} item={item} technicianId={technicianId} refresh={refresh} notify={notify} />)}</ul> : <p className="text-sm text-slate-600">No service requests.</p>}</section>;
}

import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { IdentityThumbnail } from "./IdentityThumbnail";
import { ReviewStatus } from "./ReviewStatus";
import { reviewIdentityChange } from "#/server/features/technician/replacement-functions";

type Change = Awaited<ReturnType<typeof import("#/server/features/technician/replacement-functions").getAdminIdentityChanges>>[number];
export function IdentityChangeReview({ change, refresh, notify }: { change: Change; refresh: () => Promise<void>; notify: (tone: "success" | "error", text: string) => void }) {
	const [reason, setReason] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState<"approved" | "rejected" | null>(null);
	async function review(decision: "approved" | "rejected") {
		if (decision === "rejected" && !reason.trim()) { setError("Enter a rejection reason."); return; }
		setError(""); setBusy(decision);
		try {
			const result = await reviewIdentityChange({ data: { id: change.id, decision, reason } });
			if (!result.success) throw new Error("This request is no longer pending.");
			notify("success", `Identity replacement ${decision}.`);
			await refresh().catch(() => notify("error", "Review saved, but the page could not be refreshed. Reload the page."));
		} catch (failure) { notify("error", failure instanceof Error ? failure.message : "Unable to review identity replacement."); }
		finally { setBusy(null); }
	}
	return <li className="space-y-2 rounded-lg border border-slate-200 p-3">
		{change.status !== "approved" && <IdentityThumbnail url={`/api/admin/technician-identity-replacements/${change.id}`} label="Private identity replacement proof" />}
		<div className="flex flex-wrap items-center gap-2"><ReviewStatus status={change.status} />{change.isCurrent && <span className="text-sm text-slate-600">Current replacement</span>}</div>
		{change.reason && <p className="break-words text-sm text-slate-600">Reason: {change.reason}</p>}
		{change.status === "pending" && <>
			<label className="block text-sm">Rejection reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
			{error && <p role="alert" className="text-sm text-red-700">{error}</p>}
			<div className="flex flex-wrap gap-2"><Button size="sm" isLoading={busy === "approved"} disabled={busy === "rejected"} onClick={() => void review("approved")}>Approve</Button>
				<Button size="sm" variant="outline" isLoading={busy === "rejected"} disabled={busy === "approved"} onClick={() => void review("rejected")}>Reject</Button></div>
		</>}
	</li>;
}

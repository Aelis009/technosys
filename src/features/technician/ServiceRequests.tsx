import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { submitServiceRequest, getOwnServiceRequests } from "#/server/features/technician/service-requests";

type Data = Awaited<ReturnType<typeof getOwnServiceRequests>>;
export function ServiceRequests({ data, refresh, notify }: { data: Data; refresh: () => Promise<void>; notify: (type: "success" | "error", message: string) => void }) {
	const [categoryId, setCategoryId] = useState("");
	const [busy, setBusy] = useState(false);
	async function submit() {
		if (!categoryId) return;
		setBusy(true);
		try {
			const result = await submitServiceRequest({ data: { categoryId } });
			if (!result.success) notify("error", "This category is no longer eligible or already requested. Refresh and try again.");
			else { setCategoryId(""); notify("success", "Service request submitted."); }
			await refresh().catch(() => notify("error", result.success
				? "Service request submitted, but the page could not be refreshed. Reload the page."
				: "The page could not be refreshed. Reload the page."));
		} catch { notify("error", "Unable to submit the service request."); }
		finally { setBusy(false); }
	}
	return <section className="space-y-4 border-t border-slate-200 pt-4">
		<h3 className="font-semibold">My Services</h3>
		{data.assigned.length ? <ul className="space-y-1 text-sm">{data.assigned.map((x) => <li key={x.id}>{x.name} — {x.isEnabled ? "Enabled" : "Disabled"}{x.disabledReason && <span> · Reason: {x.disabledReason}</span>}</li>)}</ul> : <p className="text-sm">Assigned: None</p>}
		{data.eligible ? <div className="flex flex-wrap items-end gap-2">
			<label className="text-sm font-medium">Request another category
				<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={busy} className="mt-1 block max-w-full rounded-lg border border-slate-300 p-2">
					<option value="">Select a category</option>
					{data.available.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
				</select>
			</label>
			<Button disabled={!categoryId} isLoading={busy} onClick={() => void submit()}>Request service</Button>
		</div> : <p className="text-sm text-slate-600">An approved, active account is required to request another service.</p>}
		<h4 className="font-medium">Request history</h4>
		{data.history.length ? <ul className="space-y-2 text-sm">{data.history.map((r) => <li key={r.id}>{r.name} — <span className="capitalize">{r.status}</span> · {new Date(r.createdAt).toLocaleDateString()}{r.reason && <p>Reason: {r.reason}</p>}</li>)}</ul> : <p className="text-sm text-slate-600">No service requests yet.</p>}
	</section>;
}

import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { changeTechnicianControl, getTechnicianControlHistory } from "#/server/features/admin/technician-controls";
import type { ControlAction } from "#/server/features/admin/technician-controls.server";

type Props = {
	technicianId: string;
	status: string;
	activeStatus: string;
	suspensionReason: string | null;
	archivedAt: Date | null;
	archiveReason: string | null;
	grants: { id: string; name: string; isEnabled: boolean; disabledReason: string | null }[];
	history: Awaited<ReturnType<typeof getTechnicianControlHistory>>;
	refresh: () => Promise<void>;
	notify: (type: "success" | "error", message: string) => void;
};

function Action({ technicianId, action, label, grantId, refresh, notify }: Pick<Props, "technicianId" | "refresh" | "notify"> & { action: ControlAction; label: string; grantId?: string }) {
	const [reason, setReason] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const required = ["disable_service", "suspend", "archive"].includes(action);
	async function submit() {
		if (required && !reason.trim()) { setError("Enter a reason."); return; }
		if (!window.confirm(`${label}? This changes the technician's access.`)) return;
		setError(""); setBusy(true);
		try {
			const result = await changeTechnicianControl({ data: { technicianId, action, grantId, reason } });
			notify(result.success ? "success" : "error", result.success ? `${label} completed.` : "This action is no longer available. Refresh and try again.");
			if (result.success) setReason("");
			await refresh().catch(() => notify("error", result.success
				? `${label} completed, but the page could not be refreshed. Reload the page.`
				: "The page could not be refreshed. Reload the page."));
		} catch { notify("error", `Unable to ${label.toLowerCase()}.`); }
		finally { setBusy(false); }
	}
	return <div className="space-y-2">
		{required && <label className="block text-sm">Reason for {label.toLowerCase()}
			<textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
		</label>}
		{error && <p role="alert" className="text-sm text-red-700">{error}</p>}
		<Button variant="outline" isLoading={busy} onClick={() => void submit()}>{label}</Button>
	</div>;
}

export function TechnicianControls(props: Props) {
	const common = { technicianId: props.technicianId, refresh: props.refresh, notify: props.notify };
	return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
		<h2 className="text-lg font-bold">Technician controls</h2>
		<p className="capitalize">Account: {props.archivedAt ? "archived" : props.activeStatus}</p>
		{props.suspensionReason && <p>Suspension reason: {props.suspensionReason}</p>}
		{props.archiveReason && <p>Archive reason: {props.archiveReason}</p>}
		{props.archivedAt ? <Action {...common} action="restore" label="Restore technician" /> : <>
			{props.status === "approved" && (props.activeStatus === "suspended"
				? <Action {...common} action="lift_suspension" label="Lift suspension" />
				: <Action {...common} action="suspend" label="Suspend technician" />)}
			<Action {...common} action="archive" label="Archive technician" />
			<h3 className="font-semibold">Assigned services</h3>
			{props.grants.length ? <ul className="space-y-3">{props.grants.map((grant) => <li key={grant.id} className="space-y-2 rounded-lg border border-slate-200 p-3">
				<p>{grant.name} — {grant.isEnabled ? "Enabled" : "Disabled"}</p>
				{grant.disabledReason && <p className="text-sm">Reason: {grant.disabledReason}</p>}
				<Action {...common} grantId={grant.id} action={grant.isEnabled ? "disable_service" : "enable_service"} label={grant.isEnabled ? "Disable service" : "Re-enable service"} />
			</li>)}</ul> : <p>No assigned services.</p>}
		</>}
		<h3 className="font-semibold">Control history</h3>
		{props.history.length ? <ul className="space-y-1 text-sm">{props.history.map((event) => <li key={event.id}>
			{event.action.replaceAll("_", " ")} · {new Date(event.createdAt).toLocaleString()} · actor {event.actorId}{event.grantId ? ` · service ${event.grantId}` : ""}{event.reason ? ` · ${event.reason}` : ""}
		</li>)}</ul> : <p className="text-sm text-slate-600">No control history.</p>}
	</section>;
}

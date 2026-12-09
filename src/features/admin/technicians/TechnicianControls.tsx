import { useState } from "react";
import { formatIndiaDateTime } from "#/lib/india-date";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { changeTechnicianControl, getTechnicianControlHistory } from "#/server/features/admin/technician-controls";
import type { ControlAction } from "#/server/features/admin/technician-controls.server";

type Props = {
	technicianId: string; technicianName: string; status: string; activeStatus: string;
	suspensionReason: string | null; archivedAt: Date | null; archiveReason: string | null;
	grants: { id: string; name: string; isEnabled: boolean; disabledReason: string | null }[];
	history: Awaited<ReturnType<typeof getTechnicianControlHistory>>;
	refresh: () => Promise<void>; notify: (type: "success" | "error", message: string) => void;
};

function Action({ technicianId, technicianName, action, label, grantId, serviceName, refresh, notify }: Pick<Props, "technicianId" | "technicianName" | "refresh" | "notify"> & { action: ControlAction; label: string; grantId?: string; serviceName?: string }) {
	const [open, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const required = ["disable_service", "suspend", "archive"].includes(action);
	const actionVariant = action === "archive"
		? "controlDanger"
		: action === "suspend" || action === "disable_service"
			? "controlWarning"
			: "controlPositive";
	const descriptions: Record<ControlAction, string> = {
		disable_service: `Disable ${serviceName} for ${technicianName}, removing access to this service.`,
		enable_service: `Re-enable ${serviceName} for ${technicianName}, restoring access to this service.`,
		suspend: `Suspend ${technicianName}'s account until the suspension is lifted.`,
		lift_suspension: `Lift the suspension on ${technicianName}'s account.`,
		archive: `Archive ${technicianName}'s account until it is restored.`,
		restore: `Restore ${technicianName}'s archived account.`,
	};
	function close() { if (!busy) { setOpen(false); setReason(""); setError(""); } }
	async function submit() {
		if (busy) return;
		if (required && !reason.trim()) { setError("Enter a reason."); return; }
		setError(""); setBusy(true);
		try {
			const result = await changeTechnicianControl({ data: { technicianId, action, grantId, reason } });
			if (!result.success) {
				setError("This action is no longer available. Refresh and try again.");
				notify("error", "This action is no longer available. Refresh and try again.");
				return;
			}
			setOpen(false); setReason("");
			notify("success", `${label} completed.`);
			await refresh().catch(() => notify("error", `${label} completed, but the page could not be refreshed. Reload the page.`));
		} catch { setError(`Unable to ${label.toLowerCase()}. Please try again.`); notify("error", `Unable to ${label.toLowerCase()}.`); }
		finally { setBusy(false); }
	}
	return <>
		<Button variant={actionVariant} isLoading={busy} onClick={() => setOpen(true)}>{label}</Button>
		<Modal open={open} onClose={close} title={label} description={descriptions[action]} disableClose={busy}>
			<form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="space-y-4">
				<label className="block text-sm font-medium">Reason ({required ? "required" : "optional"})
					<textarea autoFocus value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} aria-invalid={!!error} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
				</label>
				{error && <p role="alert" className="text-sm text-red-700">{error}</p>}
				<div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" variant={actionVariant} isLoading={busy}>{label}</Button></div>
			</form>
		</Modal>
	</>;
}

export function TechnicianControls(props: Props) {
	const common = { technicianId: props.technicianId, technicianName: props.technicianName, refresh: props.refresh, notify: props.notify };
	return <section className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-5">
			<h2 className="text-lg font-bold">Technician controls</h2>
			<p className="capitalize">Account: {props.archivedAt ? "archived" : props.activeStatus}</p>
			{props.suspensionReason && <p className="break-words">Suspension reason: {props.suspensionReason}</p>}
			{props.archiveReason && <p className="break-words">Archive reason: {props.archiveReason}</p>}
			<div className="flex flex-wrap gap-2">{props.archivedAt ? <Action {...common} action="restore" label="Restore technician" /> : <>
				{props.status === "approved" && (props.activeStatus === "suspended" ? <Action {...common} action="lift_suspension" label="Lift suspension" /> : <Action {...common} action="suspend" label="Suspend technician" />)}
				<Action {...common} action="archive" label="Archive technician" />
			</>}</div>
			<h3 className="font-semibold">Assigned services</h3>
				{props.grants.length ? <ul className="space-y-2">{props.grants.map((grant) => <li key={grant.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
					<div className="min-w-0 break-words"><p>{grant.name} — {grant.isEnabled ? "Enabled" : "Disabled"}</p>{grant.disabledReason && <p className="text-sm">Reason: {grant.disabledReason}</p>}</div>
					{!props.archivedAt && <Action {...common} grantId={grant.id} serviceName={grant.name} action={grant.isEnabled ? "disable_service" : "enable_service"} label={grant.isEnabled ? "Disable service" : "Re-enable service"} />}
				</li>)}</ul> : <p>No assigned services.</p>}
		</section>;
}

export function TechnicianControlHistory({ history }: Pick<Props, "history">) {
	return <section className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-bold">Control history</h2>
		{history.length ? (
			<ul className="space-y-2 break-words text-sm">
				{history.map((event) => <li key={event.id}>
					{event.action.replaceAll("_", " ")} · {formatIndiaDateTime(event.createdAt)} · By {event.actorName?.trim() || "Administrator"}
					{event.serviceName ? ` · ${event.serviceName}` : ""}
					{event.reason ? ` · ${event.reason}` : ""}
				</li>)}
			</ul>
		) : <p className="text-sm text-slate-600">No control history.</p>}
	</section>;
}

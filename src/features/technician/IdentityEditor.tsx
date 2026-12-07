import { useState, type FormEvent } from "react";
import { Button } from "#/components/ui/Button";

type Change = Awaited<ReturnType<typeof import("#/server/features/technician/replacement-functions").getOwnIdentityChanges>>[number];
export function IdentityEditor({ changes, refresh, notify }: { changes: Change[]; refresh: () => Promise<void>; notify: (tone: "success" | "error", text: string) => void }) {
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [validation, setValidation] = useState("");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const file = form.get("document");
		if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(file.type)) {
			setValidation("Choose a JPEG or PNG image of at most 5 MB."); return;
		}
		setValidation(""); setBusy(true);
		try {
			const response = await fetch("/api/technician/identity-replacement", { method: "POST", body: form });
			if (!response.ok) throw new Error("Unable to submit identity proof. Check for an existing pending request.");
			setEditing(false);
			notify("success", "Identity replacement submitted for review.");
			await refresh().catch(() => notify("error", "Request submitted, but the profile could not be refreshed. Reload the page."));
		} catch (error) { notify("error", error instanceof Error ? error.message : "Unable to submit identity proof."); }
		finally { setBusy(false); }
	}
	return <section className="space-y-3 border-t border-slate-200 pt-4">
		<div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Legal identity proof</h3>
			{!editing && <Button size="sm" variant="outline" disabled={changes.some((row) => row.status === "pending")} onClick={() => setEditing(true)}>Request replacement</Button>}</div>
		<p className="text-sm text-slate-600">Your existing identity proof remains in place unless the replacement is approved.</p>
		{editing && <form onSubmit={submit} className="space-y-3">
			<label className="block text-sm font-medium">Identity image (JPEG or PNG, up to 5 MB)<input required name="document" type="file" accept="image/jpeg,image/png" className="mt-1 block max-w-full text-sm" /></label>
			{validation && <p role="alert" className="text-sm text-red-700">{validation}</p>}
			<div className="flex gap-2"><Button type="submit" isLoading={busy}>Submit for review</Button><Button variant="outline" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button></div>
		</form>}
		{changes.length > 0 && <ul className="space-y-2 text-sm">{changes.map((change) => <li key={change.id} className="rounded-lg bg-slate-50 p-3">
			<span className="capitalize">{change.status}</span>{change.isCurrent ? " · Current replacement" : ""}{change.reason && <p>Reason: {change.reason}</p>}
		</li>)}</ul>}
	</section>;
}

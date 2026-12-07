import { useState, type FormEvent } from "react";
import { Button } from "#/components/ui/Button";
import { requestBankChange } from "#/server/features/technician/replacement-functions";
import { bankReplacementSchema } from "#/server/features/technician/replacementModel";

type BankData = Awaited<ReturnType<typeof import("#/server/features/technician/replacement-functions").getOwnBankChanges>>;
export function BankEditor({ bank, refresh, notify }: { bank: BankData; refresh: () => Promise<void>; notify: (tone: "success" | "error", text: string) => void }) {
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [validation, setValidation] = useState("");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const parsed = bankReplacementSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
		if (!parsed.success) { setValidation("Check the account holder, account number, IFSC and current password."); return; }
		setValidation(""); setBusy(true);
		try {
			await requestBankChange({ data: parsed.data });
			setEditing(false);
			notify("success", "Bank replacement submitted for review.");
			await refresh().catch(() => notify("error", "Request submitted, but the profile could not be refreshed. Reload the page."));
		} catch (error) { notify("error", error instanceof Error ? error.message : "Unable to submit bank replacement."); }
		finally { setBusy(false); }
	}
	return <section className="space-y-3 border-t border-slate-200 pt-4">
		<div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Bank details</h3>
			{!editing && <Button size="sm" variant="outline" disabled={bank.requests.some((row) => row.status === "pending")} onClick={() => setEditing(true)}>Request replacement</Button>}</div>
		{bank.current ? <p className="text-sm">{bank.current.holder} · {bank.current.lastFour ? `•••• ${bank.current.lastFour}` : "Account number unavailable"} · {bank.current.ifsc}</p> : <p className="text-sm">No bank details available.</p>}
		<p className="text-sm text-slate-600">Current details remain in use until a replacement is approved.</p>
		{editing && <form className="space-y-3" onSubmit={submit}>
			{([["accountHolderName", "Account holder", "text"], ["accountNumber", "New account number", "password"], ["ifscCode", "IFSC", "text"], ["password", "Current password", "password"]] as const).map(([name, label, type]) =>
				<label key={name} className="block text-sm font-medium">{label}<input required name={name} type={type} autoComplete={name === "password" ? "current-password" : "off"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>)}
			{validation && <p role="alert" className="text-sm text-red-700">{validation}</p>}
			<div className="flex gap-2"><Button type="submit" isLoading={busy}>Submit for review</Button><Button variant="outline" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button></div>
		</form>}
		{bank.requests.length > 0 && <ul className="space-y-2 text-sm">{bank.requests.map((item) => <li key={item.id} className="rounded-lg bg-slate-50 p-3">
			<span className="capitalize">{item.status}</span> · {item.holder} · •••• {item.lastFour} · {item.ifsc}
			{item.reason && <p>Reason: {item.reason}</p>}
		</li>)}</ul>}
	</section>;
}

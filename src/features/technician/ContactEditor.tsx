import { useState, type FormEvent } from "react";
import { Button } from "#/components/ui/Button";
import { requestTechnicianContactChange, verifyTechnicianContactChange } from "#/server/features/technician/contact-functions";
import { contactRequestSchema, contactVerifySchema } from "#/server/features/technician/contactModel";

export function ContactEditor({ kind, current, notify, refresh }: {
	kind: "email" | "mobile"; current: string;
	notify: (tone: "success" | "error", message: string) => void;
	refresh: () => Promise<void>;
}) {
	const [editing, setEditing] = useState(false);
	const [target, setTarget] = useState("");
	const [password, setPassword] = useState("");
	const [code, setCode] = useState("");
	const [issuedTarget, setIssuedTarget] = useState("");
	const [busy, setBusy] = useState<"request" | "verify" | null>(null);
	const [validation, setValidation] = useState("");
	const [devOtp, setDevOtp] = useState<string | undefined>();
	const label = kind === "email" ? "Staff email" : "Mobile number";
	async function request(event: FormEvent) {
		event.preventDefault();
		const parsed = contactRequestSchema.safeParse(kind === "email" ? { kind, target, password } : { kind, target });
		if (!parsed.success) { setValidation("Enter a valid new contact and current password where required."); return; }
		setValidation(""); setBusy("request");
		try {
			const result = await requestTechnicianContactChange({ data: parsed.data });
			setIssuedTarget(parsed.data.target); setPassword(""); setCode(""); setDevOtp(result.devOtp);
			notify("success", "Verification code sent.");
		} catch (error) {
			notify("error", error instanceof Error ? error.message : "Could not send verification code.");
		} finally { setBusy(null); }
	}
	async function verify(event: FormEvent) {
		event.preventDefault();
		const parsed = contactVerifySchema.safeParse({ kind, target: issuedTarget, code });
		if (!parsed.success) { setValidation("Enter the six-digit verification code."); return; }
		setValidation(""); setBusy("verify");
		try {
			await verifyTechnicianContactChange({ data: parsed.data });
			setEditing(false); setTarget(""); setCode(""); setIssuedTarget(""); setDevOtp(undefined);
			notify("success", `${label} updated.`);
			await refresh().catch(() => notify("error", "Contact updated, but the profile could not be refreshed. Reload the page."));
		} catch (error) {
			notify("error", error instanceof Error ? error.message : "Could not verify the code.");
		} finally { setBusy(null); }
	}
	return <section className="space-y-3 border-t border-slate-200 pt-4">
		<div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold">{label}</h3><p className="break-all text-sm text-slate-600">{current || "Not provided"}</p></div>
			{!editing && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Change</Button>}</div>
		{editing && <div className="space-y-3">
			<form onSubmit={request} className="space-y-3">
				<label className="block text-sm font-medium">New {label.toLowerCase()}<input type={kind === "email" ? "email" : "tel"} required value={target} onChange={(event) => { setTarget(event.target.value); setIssuedTarget(""); setDevOtp(undefined); }} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
				{kind === "email" && <label className="block text-sm font-medium">Current password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>}
				<Button type="submit" isLoading={busy === "request"} disabled={busy === "verify"}>Send code</Button>
			</form>
			{issuedTarget && <form onSubmit={verify} className="space-y-3">
				<p className="text-sm text-slate-600">Enter the code sent to {issuedTarget}. Your current contact remains unchanged until verification.</p>
				{devOtp && <p className="text-sm">Development code: {devOtp}</p>}
				<label className="block text-sm font-medium">Verification code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} maxLength={6} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
				<Button type="submit" isLoading={busy === "verify"} disabled={busy === "request"}>Verify and update</Button>
			</form>}
			{validation && <p role="alert" className="text-sm text-red-700">{validation}</p>}
			<Button variant="outline" disabled={busy !== null} onClick={() => { setEditing(false); setIssuedTarget(""); setPassword(""); setValidation(""); setDevOtp(undefined); }}>Cancel</Button>
		</div>}
	</section>;
}

import { Mail, Phone, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import {
	requestTechnicianContactChange,
	verifyTechnicianContactChange,
} from "#/server/features/technician/contact-functions";
import {
	contactRequestSchema,
	contactVerifySchema,
} from "#/server/features/technician/contactModel";

export function ContactEditor({
	kind,
	current,
	notify,
	refresh,
	editable = true,
}: {
	kind: "email" | "mobile";
	current: string;
	notify: (tone: "success" | "error", message: string) => void;
	refresh: () => Promise<void>;
	editable?: boolean;
}) {
	const [editing, setEditing] = useState(false);
	const [target, setTarget] = useState("");
	const [password, setPassword] = useState("");
	const [code, setCode] = useState("");
	const [issuedTarget, setIssuedTarget] = useState("");
	const [busy, setBusy] = useState<"request" | "verify" | null>(null);
	const [validation, setValidation] = useState("");
	const [devOtp, setDevOtp] = useState<string | undefined>();
	const label = kind === "email" ? "Email" : "Mobile number";
	const Icon = kind === "email" ? Mail : Phone;

	function close() {
		if (busy) return;
		setEditing(false);
		setTarget("");
		setPassword("");
		setCode("");
		setIssuedTarget("");
		setValidation("");
		setDevOtp(undefined);
	}

	async function request(event: FormEvent) {
		event.preventDefault();
		const parsed = contactRequestSchema.safeParse(
			kind === "email" ? { kind, target, password } : { kind, target },
		);
		if (!parsed.success) {
			setValidation(
				"Enter a valid new contact and current password where required.",
			);
			return;
		}
		setValidation("");
		setBusy("request");
		try {
			const result = await requestTechnicianContactChange({
				data: parsed.data,
			});
			setIssuedTarget(parsed.data.target);
			setPassword("");
			setCode("");
			setDevOtp(result.devOtp);
			notify("success", "Verification code sent.");
		} catch (error) {
			notify(
				"error",
				error instanceof Error
					? error.message
					: "Could not send verification code.",
			);
		} finally {
			setBusy(null);
		}
	}

	async function verify(event: FormEvent) {
		event.preventDefault();
		const parsed = contactVerifySchema.safeParse({
			kind,
			target: issuedTarget,
			code,
		});
		if (!parsed.success) {
			setValidation("Enter the six-digit verification code.");
			return;
		}
		setValidation("");
		setBusy("verify");
		try {
			await verifyTechnicianContactChange({ data: parsed.data });
			setEditing(false);
			setTarget("");
			setCode("");
			setIssuedTarget("");
			setDevOtp(undefined);
			notify("success", `${label} updated.`);
			await refresh().catch(() =>
				notify(
					"error",
					"Contact updated, but the profile could not be refreshed. Reload the page.",
				),
			);
		} catch (error) {
			notify(
				"error",
				error instanceof Error ? error.message : "Could not verify the code.",
			);
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="flex min-w-0 items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
			<div className="flex min-w-0 items-start gap-3">
				<span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
					<Icon aria-hidden="true" className="size-4" />
				</span>
				<div className="min-w-0">
					<p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
						{label}
					</p>
					<p className="mt-1 break-all text-sm font-medium text-slate-900">
						{current || "Not provided"}
					</p>
				</div>
			</div>
			{editable ? (
				<Button
					variant="outline"
					size="sm"
					className="shrink-0"
					onClick={() => {
						setValidation("");
						setEditing(true);
					}}
				>{`Change ${kind}`}</Button>
			) : null}
			<Modal
				open={editing}
				onClose={close}
				title={`Change ${kind}`}
				description={`Verify your new ${kind} before it replaces your current contact.`}
				size="md"
				disableClose={busy !== null}
			>
				<div className="space-y-5">
					<div className="flex items-start gap-3 rounded-xl bg-slate-50 p-4">
						<ShieldCheck
							aria-hidden="true"
							className="mt-0.5 size-5 shrink-0 text-brand-700"
						/>
						<p className="text-sm text-slate-700">
							Current {label.toLowerCase()}:{" "}
							<span className="break-all font-medium text-slate-900">
								{current || "Not provided"}
							</span>
							. It stays unchanged until verification is complete.
						</p>
					</div>
					<form onSubmit={request} className="space-y-4">
						<label className="block text-sm font-medium text-slate-700">
							New {label.toLowerCase()}
							<input
								type={kind === "email" ? "email" : "tel"}
								autoComplete={kind === "email" ? "email" : "tel"}
								required
								value={target}
								onChange={(event) => {
									setTarget(event.target.value);
									setIssuedTarget("");
									setDevOtp(undefined);
								}}
								className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
							/>
						</label>
						{kind === "email" ? (
							<label className="block text-sm font-medium text-slate-700">
								Current password
								<input
									type="password"
									autoComplete="current-password"
									required
									value={password}
									onChange={(event) => setPassword(event.target.value)}
									className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
								/>
							</label>
						) : null}
						<div className="flex flex-wrap gap-2">
							<Button
								type="submit"
								isLoading={busy === "request"}
								disabled={busy === "verify"}
							>
								{issuedTarget ? "Resend code" : "Send verification code"}
							</Button>
							<Button
								variant="outline"
								disabled={busy !== null}
								onClick={close}
							>
								Cancel
							</Button>
						</div>
					</form>
					{issuedTarget ? (
						<form
							onSubmit={verify}
							className="space-y-4 rounded-xl border border-slate-200 p-4"
						>
							<div>
								<h3 className="font-semibold text-slate-900">
									Enter verification code
								</h3>
								<p className="mt-1 break-words text-sm text-slate-600">
									Code sent to {issuedTarget}.
								</p>
							</div>
							{devOtp ? (
								<p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
									Development code: <strong>{devOtp}</strong>
								</p>
							) : null}
							<label className="block text-sm font-medium text-slate-700">
								Six-digit code
								<input
									inputMode="numeric"
									autoComplete="one-time-code"
									value={code}
									onChange={(event) => setCode(event.target.value)}
									maxLength={6}
									pattern="[0-9]{6}"
									className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base tracking-[0.3em] text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
								/>
							</label>
							<Button
								type="submit"
								isLoading={busy === "verify"}
								disabled={busy === "request"}
							>
								Verify and update
							</Button>
						</form>
					) : null}
					{validation ? (
						<p role="alert" className="text-sm text-rose-700">
							{validation}
						</p>
					) : null}
				</div>
			</Modal>
		</div>
	);
}

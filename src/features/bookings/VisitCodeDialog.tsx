import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { OtpInput } from "#/components/ui/OtpInput";
import { requestBookingVisitCode, verifyBookingVisitCode } from "#/server/features/bookings/booking-visit";
import { type VisitOutcome, type VisitStage, visitCodeResendSeconds } from "#/server/features/bookings/booking-visit-model";

const failures = {
	closed: "This verification is no longer available. Check the current booking status.",
	"too-early": "Verification opens 30 minutes before the scheduled start time (IST).",
	"email-unavailable": "The customer needs a verified email before a code can be sent or checked.",
	"send-failed": "The code couldn’t be emailed. Try sending it again in a minute.",
	incorrect: "The code is incorrect.",
	expired: "There is no valid code. Send a new one to the customer.",
	locked: "Too many attempts. Send a new code to the customer.",
	"outcome-mismatch": "Use the outcome in the customer’s email, or send a new code for the new outcome.",
};

export function VisitCodeDialog({ requestId, stage, close, refresh, notify }: {
	requestId: string;
	stage: VisitStage;
	close: () => void;
	refresh: () => void;
	notify: (tone: "success" | "error", message: string) => void;
}) {
	const [outcome, setOutcome] = useState<VisitOutcome>("completed");
	const [sentOutcome, setSentOutcome] = useState<VisitOutcome>();
	const [code, setCode] = useState("");
	const [busy, setBusy] = useState<"send" | "verify">();
	const [error, setError] = useState("");
	const [sent, setSent] = useState(false);
	const [remaining, setRemaining] = useState(0);
	const requestedArrival = useRef(false);
	const sendArrival = useEffectEvent(() => void send());
	useEffect(() => {
		if (stage !== "arrival" || requestedArrival.current) return;
		requestedArrival.current = true;
		sendArrival();
	}, [stage]);

	useEffect(() => {
		if (remaining <= 0) return;
		const timer = window.setTimeout(() => setRemaining((seconds) => Math.max(0, seconds - 1)), 1000);
		return () => window.clearTimeout(timer);
	}, [remaining]);

	async function send() {
		setBusy("send");
		setError("");
		try {
			const result = await requestBookingVisitCode({ data: stage === "arrival" ? { requestId, stage } : { requestId, stage, outcome } });
			if (result.status === "sent") {
				setSent(true);
				setSentOutcome(stage === "completion" ? outcome : undefined);
				setCode("");
				setRemaining(visitCodeResendSeconds);
				notify("success", "Code sent to the customer’s verified email.");
			} else if (result.status === "cooldown") {
				setRemaining(Math.max(1, Math.ceil((result.retryAt - Date.now()) / 1000)));
				if (result.codeAvailable) {
					setSent(true);
					setSentOutcome(stage === "completion" ? outcome : undefined);
				}
			} else {
				if (result.status === "send-failed") setRemaining(visitCodeResendSeconds);
				if (result.status === "send-failed") notify("error", failures[result.status]);
				else setError(failures[result.status]);
			}
		} catch {
			notify("error", "The code couldn’t be sent. Try again.");
		} finally {
			setBusy(undefined);
		}
	}

	async function verify(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy || !sent || outcomeChanged) return;
		if (!/^\d{6}$/.test(code.trim())) {
			setError("Enter the 6-digit code.");
			return;
		}
		setBusy("verify");
		setError("");
		try {
			const result = await verifyBookingVisitCode({ data: stage === "arrival" ? { requestId, stage, code } : { requestId, stage, code, outcome } });
			if (result === "verified") {
				notify("success", stage === "arrival" ? "Arrival verified. Service is now in progress." : "Visit closed and verified.");
				close();
				refresh();
			} else if (result === "incorrect" || result === "locked" || result === "expired" || result === "outcome-mismatch") {
				setError(failures[result]);
			} else {
				notify("error", failures[result]);
				refresh();
			}
		} catch {
			notify("error", "The code couldn’t be verified. Try again.");
		} finally {
			setBusy(undefined);
		}
	}

	const outcomeChanged = sentOutcome !== undefined && sentOutcome !== outcome;
	return <Modal open onClose={close} disableClose={Boolean(busy)} title={stage === "arrival" ? "Verify arrival" : "Verify completion"}
		description="Technosys emails the code to the customer. Ask them to share it when they’re ready.">
		<form onSubmit={verify} className="space-y-4">
			{stage === "completion" && (
				<label className="block text-sm font-semibold">Visit outcome
					<select className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" value={outcome} disabled={Boolean(busy)} onChange={(event) => {
						setOutcome(event.currentTarget.value === "visit_only" ? "visit_only" : "completed");
						setCode("");
						setError("");
					}}>
						<option value="completed">Service completed</option>
						<option value="visit_only">Visit only — work wasn’t completed</option>
					</select>
				</label>
			)}
			{(stage === "arrival" || sent) && (
				<OtpInput aria-label="6-digit code" value={code} readOnly={Boolean(busy)} required
					onChange={(value) => { setCode(value); setError(""); }} />
			)}
			{outcomeChanged && <p className="text-sm text-slate-600">Send a new code for the changed outcome before verifying.</p>}
			{error && <p role="alert" className="text-sm text-red-800">{error}</p>}
			<div className="flex flex-wrap gap-2">
				{(stage === "arrival" || sent) && <Button type="submit" size="sm" isLoading={busy === "verify"}
					disabled={busy === "send" || !sent || outcomeChanged || code.length !== 6}>Verify code</Button>}
				<Button type="button" size="sm" variant="outline" isLoading={busy === "send"} disabled={busy === "verify" || remaining > 0}
					onClick={() => void send()}>{busy === "send" ? "Sending code…" : remaining > 0 ? `Send again in ${remaining}s` : sent ? "Resend code by email" : "Send code by email"}</Button>
			</div>
		</form>
	</Modal>;
}

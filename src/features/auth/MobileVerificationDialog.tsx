import { useEffect, useState } from "react";
import { Button } from "#/components/ui";
import { Modal } from "#/components/ui/Modal";
import { OtpInput } from "#/components/ui/OtpInput";

export function MobileVerificationDialog({
	mobile,
	busy,
	message,
	resendAt,
	onClose,
	onVerify,
	onResend,
}: {
	mobile: string;
	busy?: "verify" | "resend";
	message: string;
	resendAt: number;
	onClose: () => void;
	onVerify: (code: string) => void;
	onResend: () => void;
}) {
	const [code, setCode] = useState("");
	const [now, setNow] = useState(Date.now);
	const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));

	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 250);
		return () => window.clearInterval(timer);
	}, []);

	return (
		<Modal open size="sm" title="Verify mobile number" onClose={onClose}
			disableClose={Boolean(busy)} description={`Enter the six-digit code sent to ${mobile}.`}>
			<form className="space-y-4" onSubmit={(event) => {
				event.preventDefault();
				if (!busy && code.length === 6) onVerify(code);
			}}>
				<OtpInput value={code} onChange={setCode} readOnly={Boolean(busy)} required />
				{message && <output className="block text-sm text-slate-700">{message}</output>}
				<Button type="submit" fullWidth isLoading={busy === "verify"} disabled={busy === "resend" || code.length !== 6}>
					Verify code
				</Button>
				<Button variant="ghost" type="button" isLoading={busy === "resend"} disabled={remaining > 0 || busy === "verify"}
					onClick={() => {
						setCode("");
						onResend();
					}}>
					{remaining > 0 ? `Resend OTP in ${remaining}s` : "Resend OTP"}
				</Button>
			</form>
		</Modal>
	);
}

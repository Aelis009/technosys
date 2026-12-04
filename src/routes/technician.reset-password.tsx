import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import { FormField, TextInput } from "#/components/ui/FormField";
import { AuthPageCard } from "#/features/auth/AuthPageCard";
import {
	requestStaffPasswordReset,
	resetStaffPassword,
	verifyStaffPasswordReset,
} from "#/server/auth/passwordReset";

export const Route = createFileRoute("/technician/reset-password")({
	component: StaffPasswordReset,
});

function StaffPasswordReset() {
	const requestCode = useServerFn(requestStaffPasswordReset);
	const verifyCode = useServerFn(verifyStaffPasswordReset);
	const reset = useServerFn(resetStaffPassword);
	const [email, setEmail] = useState("");
	const [stage, setStage] = useState<"email" | "code" | "password" | "done">(
		"email",
	);
	const [proof, setProof] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function sendCode(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setBusy(true);
		setError("");
		try {
			await requestCode({ data: { email } });
			setStage("code");
		} catch {
			setError(
				"Password reset email is currently unavailable. Try again later.",
			);
		} finally {
			setBusy(false);
		}
	}

	function startOver() {
		setProof("");
		setError("");
		setStage("email");
	}

	async function confirmCode(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const code = String(new FormData(event.currentTarget).get("code") ?? "");
		setBusy(true);
		setError("");
		try {
			const result = await verifyCode({ data: { email, code } });
			if (!result.proof) {
				setError(
					"That code is invalid or expired. Check the code or request a new one.",
				);
				return;
			}
			setProof(result.proof);
			setStage("password");
		} catch {
			setError("Unable to verify the code. Try again later.");
		} finally {
			setBusy(false);
		}
	}

	async function changePassword(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const password = String(fields.get("password") ?? "");
		if (password !== fields.get("confirmation")) {
			setError("Passwords do not match.");
			return;
		}
		setBusy(true);
		setError("");
		try {
			const { ok } = await reset({ data: { email, proof, password } });
			if (ok) {
				setProof("");
				setStage("done");
			} else setError("Your reset session has expired. Request a new code.");
		} catch {
			setError("Unable to reset your password. Try again later.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<PublicLayout>
			<AuthPageCard
				title="Reset password"
				description="For administrator and technician accounts."
			>
				{stage === "email" ? (
					<form className="space-y-4" onSubmit={sendCode}>
						<FormField
							id="reset-email"
							label="Registered email"
							hint="Use the email you sign in with."
							required
						>
							<TextInput
								id="reset-email"
								type="email"
								autoComplete="email"
								maxLength={255}
								value={email}
								onChange={(event) => setEmail(event.target.value)}
								required
							/>
						</FormField>
						<Button type="submit" fullWidth isLoading={busy}>
							Send reset code
						</Button>
					</form>
				) : stage === "code" ? (
					<form key="verify-code" className="space-y-4" onSubmit={confirmCode}>
						<output className="block break-words text-sm text-slate-600">
							If that email is registered to a staff account, we’ll send a
							six-digit code to it. Check your inbox and spam folder.
						</output>
						<FormField id="reset-code" label="Email code" required>
							<TextInput
								id="reset-code"
								name="code"
								inputMode="numeric"
								autoComplete="one-time-code"
								maxLength={6}
								pattern="[0-9]{6}"
								required
							/>
						</FormField>
						<Button type="submit" fullWidth isLoading={busy}>
							Verify code
						</Button>
						<button
							type="button"
							disabled={busy}
							className="text-sm font-semibold text-brand-700 underline"
							onClick={startOver}
						>
							Request another code
						</button>
					</form>
				) : stage === "password" ? (
					<form
						key="new-password"
						className="space-y-4"
						onSubmit={changePassword}
					>
						<output className="block text-sm text-slate-600">
							Email verified. Set your new password.
						</output>
						<FormField
							id="reset-password"
							label="New password"
							hint="Use at least 8 characters."
							required
						>
							<TextInput
								id="reset-password"
								name="password"
								type="password"
								autoComplete="new-password"
								minLength={8}
								maxLength={128}
								required
							/>
						</FormField>
						<FormField
							id="reset-confirmation"
							label="Confirm password"
							required
						>
							<TextInput
								id="reset-confirmation"
								name="confirmation"
								type="password"
								autoComplete="new-password"
								minLength={8}
								maxLength={128}
								required
							/>
						</FormField>
						<Button type="submit" fullWidth isLoading={busy}>
							Reset password
						</Button>
						<button
							type="button"
							disabled={busy}
							className="text-sm font-semibold text-brand-700 underline"
							onClick={startOver}
						>
							Start over
						</button>
					</form>
				) : (
					<output>Password reset. Sign in with your new password.</output>
				)}
				{error ? (
					<p role="alert" className="mt-3 text-sm text-red-700">
						{error}
					</p>
				) : null}
				<Link
					to="/technician/login"
					className="mt-4 inline-block text-sm font-semibold text-brand-700 underline"
				>
					Back to login
				</Link>
			</AuthPageCard>
		</PublicLayout>
	);
}

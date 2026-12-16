import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button, FormField, TextInput } from "#/components/ui";
import { PasswordInput } from "#/components/ui/PasswordInput";
import { AuthPageCard } from "#/features/auth/AuthPageCard";
import { redirectSignedInUser } from "#/features/auth/redirectSignedInUser";
import { getTechnicianHome } from "#/features/auth/staffHome";
import { loginStaff } from "#/server/auth/staffLogin";

export const Route = createFileRoute("/technician/login")({
	beforeLoad: ({ context }) => redirectSignedInUser(context.auth),
	component: Login,
});

function Login() {
	const login = useServerFn(loginStaff);
	const router = useRouter();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setBusy(true);
		setError("");
		try {
			const result = await login({ data: { email, password } });
			await router.invalidate();
			await router.navigate({
				to:
					result.role === "admin"
						? "/admin/dashboard"
						: getTechnicianHome(result.canAccessDashboard),
			});
		} catch (cause) {
			setError(
				cause instanceof Error
					? cause.message
					: "Unable to log in. Please try again.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<PublicLayout>
			<AuthPageCard
				title="Staff login"
				description="Sign in with your email and password."
			>
				<form onSubmit={submit} className="space-y-5">
					<FormField id="email" label="Email" required>
						<TextInput
							id="email"
							type="email"
							autoComplete="username"
							required
							value={email}
							onChange={(event) => setEmail(event.target.value)}
						/>
					</FormField>
					<FormField id="password" label="Password" required>
						<PasswordInput
							id="password"
							autoComplete="current-password"
							required
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
					</FormField>
					<div className="text-right">
						<Link
							to="/technician/reset-password"
							preload={false}
							className="text-sm font-semibold text-brand-700 underline"
						>
							Forgot password?
						</Link>
					</div>
					{error ? <p role="alert">{error}</p> : null}
					<Button type="submit" fullWidth isLoading={busy}>
						Login
					</Button>
				</form>
				<p className="border-t border-slate-200 pt-4 text-center text-sm text-slate-600">
					Don’t have an account?{" "}
					<Link
						to="/technician/register"
						className="font-semibold text-brand-700 underline"
					>
						Register as a technician
					</Link>
				</p>
			</AuthPageCard>
		</PublicLayout>
	);
}

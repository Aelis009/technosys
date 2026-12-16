import { createTransport } from "nodemailer";
import { brandedEmail } from "../email-templates.ts";
import { getServerEnv } from "../env.ts";
import {
	type ResetTrace,
	smtpResultFields,
} from "./passwordResetLog.server.ts";

export function createResetEmailSender(trace: ResetTrace) {
	const {
		SMTP_HOST: host,
		SMTP_PORT: configuredPort,
		SMTP_USER: user,
		SMTP_PASS: pass,
		EMAIL_FROM: from,
	} = getServerEnv();
	const port = Number(configuredPort ?? "587");
	if (
		!host ||
		!user ||
		!pass ||
		!from ||
		!Number.isInteger(port) ||
		port < 1 ||
		port > 65_535
	) {
		trace.event("smtp.config_missing_or_invalid");
		throw new Error("Password reset email is currently unavailable.");
	}
	const secure = port === 465;
	trace.event("smtp.config_ready", {
		port,
		tls: secure ? "implicit" : "STARTTLS",
	});
	const transport = createTransport({
		host,
		port,
		secure,
		requireTLS: !secure,
		auth: { user, pass },
		dnsTimeout: 4_000,
		connectionTimeout: 4_000,
		greetingTimeout: 4_000,
		socketTimeout: 4_000,
		disableFileAccess: true,
		disableUrlAccess: true,
	});

	return async (to: string, code: string) => {
		trace.event("smtp.send_started");
		const body = brandedEmail({
			label: "Account security",
			title: "Reset your password",
			intro: "Enter this code on the Technosys password reset page to continue.",
			code: { value: code, minutes: 10 },
			note: "If you didn’t request a password reset, you can ignore this email.",
		});
		const result = await transport.sendMail({
			from,
			to,
			subject: "Technosys password reset code",
			...body,
		});
		if (!result.accepted.length) throw new Error("No SMTP recipient accepted.");
		trace.event("smtp.relay_accepted", {
			...smtpResultFields(result.response),
			acceptedCount: result.accepted.length,
			rejectedCount: result.rejected.length,
		});
	};
}

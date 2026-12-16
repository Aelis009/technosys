import { createTransport } from "nodemailer";
import { getServerEnv } from "./env.ts";

export type EmailOptions = {
	html?: string;
	attachments?: { filename: string; content: Buffer; contentType: string }[];
	messageId?: string;
};

export function serviceEmailSender() {
	const env = getServerEnv();
	const port = Number(env.SMTP_PORT ?? "587");
	if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.EMAIL_FROM || !Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error("Email delivery is currently unavailable.");
	}
	const transport = createTransport({
		host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
		auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, dnsTimeout: 4000,
		connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 4000,
		disableFileAccess: true, disableUrlAccess: true,
	});
	return async (to: string, subject: string, text: string, options?: EmailOptions) => {
		const result = await transport.sendMail({ from: env.EMAIL_FROM, to, subject, text, ...options });
		if (!result.accepted.length) throw new Error("Email was not accepted.");
	};
}

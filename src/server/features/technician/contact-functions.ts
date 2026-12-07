import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { contactRequestSchema, contactVerifySchema } from "./contactModel.ts";

async function delivery(kind: "email" | "mobile", capture?: (code: string) => void) {
	const { getServerEnv } = await import("../../env.ts");
	const env = getServerEnv();
	if (kind === "email") {
		const { createTransport } = await import("nodemailer");
		const port = Number(env.SMTP_PORT ?? "587");
		if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.EMAIL_FROM || !Number.isInteger(port) || port < 1 || port > 65535)
			throw new Error("Email verification is unavailable.");
		const transport = createTransport({ host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
			auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, dnsTimeout: 4000, connectionTimeout: 4000,
			greetingTimeout: 4000, socketTimeout: 4000, disableFileAccess: true, disableUrlAccess: true });
		return {
			send: async (target: string, code: string) => {
				const result = await transport.sendMail({ from: env.EMAIL_FROM, to: target, subject: "Technosys email change verification",
					text: `Your email change code is ${code}. It expires in 5 minutes. If you did not request this, ignore this email.` });
				if (!result.accepted.length) throw new Error("Delivery failed");
				return null;
			},
			check: async () => false,
		};
	}
	const { usesTwilioVerify, twilioVerifyConfig, startTwilioVerification, checkTwilioVerification, verificationSidPattern } = await import("../../auth/twilioVerify.ts");
	if (!usesTwilioVerify(env)) {
		// Only test/development environments may use local codes; do not expose them in production.
		return { send: async (_target: string, code: string) => {
			if (env.NODE_ENV === "development") capture?.(code);
			return null;
		}, check: async () => false };
	}
	const config = twilioVerifyConfig(env);
	if (!config) throw new Error("SMS verification is unavailable.");
	return {
		send: async (target: string) => startTwilioVerification(config, target),
		check: async (target: string, code: string, sid: string) =>
			verificationSidPattern.test(sid) && await checkTwilioVerification(config, sid, target, code) === "approved",
	};
}

export const requestTechnicianContactChange = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((input: unknown) => contactRequestSchema.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireTechnicianWritable } = await import("../../auth/guards.ts");
		const user = await requireTechnicianWritable();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { issueTechnicianContactChallenge } = await import("./contact.server.ts");
		let devOtp: string | undefined;
		await issueTechnicianContactChallenge(db, user.id, data, getServerEnv().OTP_SECRET, await delivery(data.kind, (code) => { devOtp = code; }));
		return { success: true as const, devOtp };
	});

export const verifyTechnicianContactChange = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((input: unknown) => contactVerifySchema.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { requireTechnicianWritable } = await import("../../auth/guards.ts");
		const user = await requireTechnicianWritable();
		const { db } = await import("../../../db/index.ts");
		const { getServerEnv } = await import("../../env.ts");
		const { completeTechnicianContactChallenge } = await import("./contact.server.ts");
		await completeTechnicianContactChallenge(db, user.id, data, getServerEnv().OTP_SECRET, await delivery(data.kind));
		return { success: true as const };
	});

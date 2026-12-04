import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "./csrfMiddleware.ts";
import {
	resetEmailInput,
	resetPasswordInput,
	verifyResetCodeInput,
} from "./passwordResetModel.ts";

export const requestStaffPasswordReset = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((input: unknown) => resetEmailInput.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const start = performance.now();
		const { trackResetRequest } = await import("./passwordResetLog.server.ts");
		return trackResetRequest("request", async (trace) => {
			const { issueStaffPasswordReset } = await import(
				"./passwordReset.server.ts"
			);
			await issueStaffPasswordReset(data.email, undefined, trace);
			// Reduce the timing signal from sending mail only for eligible accounts.
			const remaining = 5_000 - (performance.now() - start);
			if (remaining > 0)
				await new Promise((resolve) => setTimeout(resolve, remaining));
			return { ok: true as const };
		});
	});

export const verifyStaffPasswordReset = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((input: unknown) => verifyResetCodeInput.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { trackResetRequest } = await import("./passwordResetLog.server.ts");
		return trackResetRequest("verify", async (trace) => {
			const { verifyStaffResetCode } = await import(
				"./passwordReset.server.ts"
			);
			const proof = await verifyStaffResetCode(data);
			trace.event(proof ? "verify.code_verified" : "verify.code_rejected");
			return { proof };
		});
	});

export const resetStaffPassword = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((input: unknown) => resetPasswordInput.parse(input))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { trackResetRequest } = await import("./passwordResetLog.server.ts");
		return trackResetRequest("reset", async (trace) => {
			const { completeStaffPasswordReset } = await import(
				"./passwordReset.server.ts"
			);
			const ok = await completeStaffPasswordReset(data);
			trace.event(
				ok ? "reset.password_updated_sessions_revoked" : "reset.proof_rejected",
			);
			return { ok };
		});
	});

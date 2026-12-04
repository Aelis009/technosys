import { randomUUID } from "node:crypto";

type Fields = Record<string, string | number | undefined>;

export function resetTrace(operation: "request" | "verify" | "reset") {
	const ref = randomUUID();
	const start = performance.now();
	return {
		event(stage: string, fields: Fields = {}) {
			if (process.env.NODE_ENV === "test") return;
			console.info("[Staff password reset]", {
				ref,
				operation,
				stage,
				elapsedMs: Math.round(performance.now() - start),
				...fields,
			});
		},
	};
}

export type ResetTrace = ReturnType<typeof resetTrace>;

export function smtpErrorFields(error: unknown): Fields {
	const data = error as {
		code?: unknown;
		responseCode?: unknown;
		command?: unknown;
	} | null;
	const commands = [
		"CONN",
		"EHLO",
		"HELO",
		"STARTTLS",
		"AUTH",
		"AUTH PLAIN",
		"AUTH LOGIN",
		"MAIL FROM",
		"RCPT TO",
		"DATA",
		"API",
	];
	return {
		code:
			typeof data?.code === "string" && /^[A-Z][A-Z0-9_]{0,23}$/.test(data.code)
				? data.code
				: undefined,
		smtpStatus:
			typeof data?.responseCode === "number" &&
			data.responseCode >= 100 &&
			data.responseCode <= 599
				? data.responseCode
				: undefined,
		smtpCommand:
			typeof data?.command === "string" && commands.includes(data.command)
				? data.command
				: undefined,
	};
}

export function smtpResultFields(response: string): Fields {
	return {
		smtpStatus: Number(/^\s*(\d{3})\b/.exec(response)?.[1]) || undefined,
		// Do not log the raw reply: it can contain a mailbox or provider policy detail.
		relayQueueId: /\bqueued as\s+<?([A-Za-z0-9_-]{6,128})>?(?=\s|$)/i.exec(
			response,
		)?.[1],
	};
}

export async function trackResetRequest<T>(
	operation: "request" | "verify" | "reset",
	run: (trace: ResetTrace) => Promise<T>,
): Promise<T> {
	const trace = resetTrace(operation);
	trace.event("handler.started");
	try {
		const result = await run(trace);
		trace.event("handler.completed");
		return result;
	} catch (error) {
		trace.event("handler.failed", smtpErrorFields(error));
		throw new Error("Password recovery is temporarily unavailable.");
	}
}

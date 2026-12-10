import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export class CsrfError extends Error {
	readonly status = 403;

	constructor() {
		super("Request origin is not allowed.");
		this.name = "CsrfError";
	}
}

export function expectedRequestOrigin(request: Request): string {
	// Render terminates HTTPS at its proxy. Trust the deployment's configured
	// URL instead of reconstructing it from incoming forwarded headers.
	return new URL(process.env.RENDER_EXTERNAL_URL || request.url).origin;
}

export function assertSameOrigin(request: Request = getRequest()): void {
	const origin = request.headers.get("origin");
	if (!origin) throw new CsrfError();

	let requestOrigin: string;
	let suppliedOrigin: string;
	try {
		requestOrigin = expectedRequestOrigin(request);
		suppliedOrigin = new URL(origin).origin;
	} catch {
		throw new CsrfError();
	}

	if (
		suppliedOrigin !== requestOrigin ||
		request.headers.get("sec-fetch-site") === "cross-site"
	) {
		throw new CsrfError();
	}
}

export const csrfMiddleware = createMiddleware({ type: "function" }).server(
	async ({ next }) => {
		assertSameOrigin();
		return next();
	},
);

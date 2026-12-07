import { createServerFn } from "@tanstack/react-start";

export const getTechnicianProfilePage = createServerFn({ method: "GET" }).handler(async () => {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { readProfilePage } = await import("./profile-page.server.ts");
	return readProfilePage();
});

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { parseCustomerSearch } from "./admin-model.ts";

export const getAdminCustomers = createServerFn({ method: "GET" })
	.validator((raw: unknown) => z.record(z.string(), z.unknown()).parse(raw))
	.handler(async ({ data }) => {
		const { setResponseHeader } = await import("@tanstack/react-start/server");
		setResponseHeader("Cache-Control", "private, no-store");
		const { loadAdminCustomers } = await import("./admin-request.server.ts");
		return loadAdminCustomers(parseCustomerSearch(data));
	});

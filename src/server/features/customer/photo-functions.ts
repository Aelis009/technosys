import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";

export const uploadCustomerPhoto = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.validator((input: FormData) => {
		const file = input.get("photo");
		if (!(file instanceof File) || [...input.keys()].some((key) => key !== "photo") || input.getAll("photo").length !== 1)
			throw new Error("Choose a photo.");
		return input;
	})
	.handler(async ({ data }) => {
		const { changeCustomerPhoto } = await import("./photo.server.ts");
		await changeCustomerPhoto(data.get("photo") as File);
		return { success: true };
	});
export const removeCustomerPhoto = createServerFn({ method: "POST" }).middleware([csrfMiddleware])
	.handler(async () => {
		const { changeCustomerPhoto } = await import("./photo.server.ts");
		await changeCustomerPhoto(null);
		return { success: true };
	});

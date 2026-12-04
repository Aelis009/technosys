import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const coordinate = (min: number, max: number) =>
	z.union([z.literal(""), z.string().trim().regex(/^-?\d{1,3}(\.\d{1,7})?$/)])
		.refine((value) => value === "" || (Number(value) >= min && Number(value) <= max));

export const customerAddressSchema = z.object({
	id: z.string().uuid().optional(),
	label: text(50),
	addressLine: text(550),
	area: z.string().trim().max(150),
	city: text(100),
	state: text(100),
	pincode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid six-digit PIN."),
	latitude: coordinate(-90, 90),
	longitude: coordinate(-180, 180),
	isDefault: z.boolean(),
}).strict().refine((value) => (value.latitude === "") === (value.longitude === ""), {
	message: "Enter both coordinates or leave both blank.",
	path: ["longitude"],
});

export const addressIdSchema = z.object({ id: z.string().uuid() }).strict();

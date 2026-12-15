import { z } from "zod";

export const historyPageSize = 10;
export const packagePageSize = 12;
export type PackageHighlight = "Popular" | "Recommended";
export const packageIdInput = z.strictObject({ packageId: z.uuid() });
export const purchaseIdInput = z.strictObject({ purchaseId: z.uuid() });
export const packageSearch = z.object({
	q: z.string().trim().max(100).optional(),
	status: z.enum(["active", "inactive"]).optional(),
	page: z.coerce.number().int().min(1).max(100_000).optional(),
});
export const historySearch = packageSearch.pick({ page: true });
export const packageInput = z.strictObject({
	id: z.uuid().optional(),
	name: z.string().trim().min(1).max(100),
	description: z.string().trim().max(500),
	price: z
		.string()
		.regex(/^\d{1,7}(?:\.\d{1,2})?$/, "Enter a valid INR amount.")
		.transform((value) => {
			const [whole, fraction = ""] = value.split(".");
			return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
		})
		.pipe(z.number().int().min(100, "Price must be at least ₹1.")),
	coins: z
		.string()
		.regex(/^\d{1,10}(?:\.\d{1,2})?$/, "Enter up to two decimal places.")
		.refine((value) => /[1-9]/.test(value), "Coins must be above zero."),
});
export const packageStatusInput = z.strictObject({
	id: z.uuid(),
	isActive: z.boolean(),
});
export const orderIdSchema = z.string().regex(/^order_[A-Za-z0-9]{1,48}$/);
export const paymentIdSchema = z.string().regex(/^pay_[A-Za-z0-9]{1,48}$/);
export const checkoutProofInput = z.strictObject({
	orderId: orderIdSchema,
	paymentId: paymentIdSchema,
	signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

const rupees = new Intl.NumberFormat("en-IN", {
	style: "currency",
	currency: "INR",
});
export const formatPrice = (paise: number) => rupees.format(paise / 100);

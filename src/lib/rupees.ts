import { z } from "zod";

export const rupeeInputPattern = "[0-9]{1,8}(\\.[0-9]{1,2})?";

export function rupeesToPaise(minimum: number, label: string) {
	return z.string()
		.trim()
		.regex(new RegExp(`^${rupeeInputPattern}$`), `Enter ${label} in rupees with up to two decimal places.`)
		.transform((value) => {
			const [rupees, fraction = ""] = value.split(".");
			return Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
		})
		.pipe(z.number().int().min(minimum, `Enter ${label} of at least ₹${(minimum / 100).toFixed(2)}.`)
			.max(2_147_483_647, `Enter ${label} of at most ₹21,474,836.47.`));
}

export function paiseToRupees(paise: number) {
	return (paise / 100).toFixed(2);
}

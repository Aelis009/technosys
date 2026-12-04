import { z } from "zod";

export const resetEmailInput = z.object({
	email: z
		.string()
		.trim()
		.max(255)
		.email("Enter a valid email address.")
		.toLowerCase(),
});

export const verifyResetCodeInput = resetEmailInput.extend({
	code: z
		.string()
		.trim()
		.regex(/^[0-9]{6}$/, "Enter the six-digit code."),
});

export const resetPasswordInput = resetEmailInput.extend({
	proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
	password: z.string().min(8, "Use at least 8 characters.").max(128),
});

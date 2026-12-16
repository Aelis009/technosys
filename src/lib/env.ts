import { z } from "zod";

export const serverEnvSchema = z.object({
	DATABASE_URL: z
		.string()
		.url()
		.refine(
			(value) => /^postgres(?:ql)?:\/\//i.test(value),
			"DATABASE_URL must be a PostgreSQL connection URL",
		),
	REALTIME_DATABASE_URL: z.string().url().refine((value) => /^postgres(?:ql)?:\/\//i.test(value)).or(z.literal("")).optional(),
	NODE_ENV: z
		.enum(["development", "test", "production"])
		.default("development"),
	// Required for session encryption and bank-account AES key derivation
	JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters."),
	// Required for HMAC-SHA256 OTP hashing
	OTP_SECRET: z.string().min(32, "OTP_SECRET must be at least 32 characters."),
	// Twilio – required in production, optional in development (OTP returned in response)
	TWILIO_ACCOUNT_SID: z.string().optional(),
	TWILIO_AUTH_TOKEN: z.string().optional(),
	TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
	TWILIO_VERIFY_IN_DEV: z.enum(["0", "1"]).default("0"),
	SMTP_HOST: z.string().optional(),
	SMTP_PORT: z.string().optional(),
	SMTP_USER: z.string().optional(),
	SMTP_PASS: z.string().optional(),
	EMAIL_FROM: z.string().optional(),
	APP_PUBLIC_URL: z.httpUrl().or(z.literal("")).optional(),
	INVOICE_BUSINESS_NAME: z.string().optional(),
	INVOICE_BUSINESS_ADDRESS: z.string().optional(),
	INVOICE_SUPPORT_EMAIL: z.string().optional(),
	INVOICE_SUPPORT_PHONE: z.string().optional(),
	CLOUDINARY_CLOUD_NAME: z.string().optional(),
	CLOUDINARY_API_KEY: z.string().optional(),
	CLOUDINARY_API_SECRET: z.string().optional(),
	REVERSE_GEOCODER_URL: z.string().optional(),
	RAZORPAY_KEY_ID: z.string().optional(),
	RAZORPAY_KEY_SECRET: z.string().optional(),
	RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
	RAZORPAY_BOOKING_WEBHOOK_SECRET: z.string().optional(),
	RAZORPAY_BOOKING_CHECKOUT_ENABLED: z.enum(["0", "1"]).default("0"),
});

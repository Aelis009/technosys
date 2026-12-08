ALTER TABLE "customer_booking_requests" DROP CONSTRAINT "customer_booking_requests_status_check";
--> statement-breakpoint
ALTER TABLE "customer_booking_requests" ADD CONSTRAINT "customer_booking_requests_status_check" CHECK ("status" IN ('searching', 'expired', 'accepted', 'confirmed'));
--> statement-breakpoint
ALTER TABLE "booking_reservations" ADD COLUMN "confirmed_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE "booking_payments" (
	"request_id" uuid PRIMARY KEY REFERENCES "customer_booking_requests" ("id") ON DELETE RESTRICT,
	"provider_order_id" varchar(64) UNIQUE,
	"provider_payment_id" varchar(64) UNIQUE,
	"provider_refund_id" varchar(64) UNIQUE,
	"amount_paise" integer NOT NULL,
	"status" text NOT NULL,
	"captured_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_payments_amount_check" CHECK ("amount_paise" >= 100),
	CONSTRAINT "booking_payments_state_check" CHECK ((
		("status" in ('creating', 'review') and "provider_order_id" is null and "provider_payment_id" is null)
		or ("status" = 'open' and "provider_order_id" is not null and "provider_payment_id" is null)
		or ("status" in ('paid', 'refund_pending', 'refund_review', 'refunded') and "provider_order_id" is not null and "provider_payment_id" is not null)
	) and ("provider_payment_id" is null) = ("captured_at" is null)
	and ("provider_refund_id" is null or "status" in ('refund_pending', 'refund_review', 'refunded'))
	and ("status" <> 'refunded' or "provider_refund_id" is not null))
);
--> statement-breakpoint
CREATE INDEX "booking_payments_reconciliation_idx" ON "booking_payments" ("status", "next_check_at");

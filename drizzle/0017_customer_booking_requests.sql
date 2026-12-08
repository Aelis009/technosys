CREATE TABLE "customer_booking_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT,
	"address_id" uuid NOT NULL,
	"subcategory_id" uuid NOT NULL REFERENCES "sub_service_categories" ("id") ON DELETE RESTRICT,
	"category_name" text NOT NULL,
	"service_name" text NOT NULL,
	"service_description" text NOT NULL,
	"service_charge_paise" integer NOT NULL,
	"coins_required" numeric(12,2) NOT NULL,
	"address_snapshot" jsonb NOT NULL,
	"slot_date" date NOT NULL,
	"slot_hour" smallint NOT NULL,
	"status" text DEFAULT 'searching' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_booking_requests_slot_hour_check" CHECK ("slot_hour" BETWEEN 8 AND 19),
	CONSTRAINT "customer_booking_requests_charge_check" CHECK ("service_charge_paise" >= 100 AND "coins_required" >= 0),
	CONSTRAINT "customer_booking_requests_status_check" CHECK ("status" IN ('searching', 'expired', 'accepted')),
	CONSTRAINT "customer_booking_requests_deadline_check" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE INDEX "customer_booking_requests_owner_created_idx" ON "customer_booking_requests" ("customer_id", "created_at");
--> statement-breakpoint
CREATE INDEX "customer_booking_requests_retry_idx" ON "customer_booking_requests" ("customer_id", "subcategory_id", "address_id", "created_at");
--> statement-breakpoint
CREATE TABLE "technician_booking_offers" (
	"request_id" uuid NOT NULL REFERENCES "customer_booking_requests" ("id") ON DELETE CASCADE,
	"technician_id" uuid NOT NULL REFERENCES "technician_profiles" ("id") ON DELETE RESTRICT,
	CONSTRAINT "technician_booking_offers_pk" PRIMARY KEY ("request_id", "technician_id")
);
--> statement-breakpoint
CREATE INDEX "technician_booking_offers_technician_idx" ON "technician_booking_offers" ("technician_id");

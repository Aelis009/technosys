ALTER TABLE "technician_booking_offers" ADD COLUMN "declined_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE "booking_reservations" (
	"request_id" uuid PRIMARY KEY REFERENCES "customer_booking_requests" ("id") ON DELETE RESTRICT,
	"technician_id" uuid NOT NULL REFERENCES "technician_profiles" ("id") ON DELETE RESTRICT,
	"slot_date" date NOT NULL,
	"slot_hour" smallint NOT NULL,
	"coins" numeric(12,2) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_reservations_hour_check" CHECK ("slot_hour" BETWEEN 8 AND 19),
	CONSTRAINT "booking_reservations_coins_check" CHECK ("coins" >= 0),
	CONSTRAINT "booking_reservations_deadline_check" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "booking_reservations_live_slot_idx" ON "booking_reservations" ("technician_id", "slot_date", "slot_hour") WHERE "released_at" IS NULL;

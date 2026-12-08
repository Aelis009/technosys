ALTER TABLE "sub_service_categories" ALTER COLUMN "price" SET DEFAULT '0.00';
--> statement-breakpoint
ALTER TABLE "sub_service_categories" ADD COLUMN "visit_fee_paise" integer;
--> statement-breakpoint
ALTER TABLE "sub_service_categories" ADD CONSTRAINT "sub_service_categories_visit_fee_check" CHECK ("visit_fee_paise" >= 100);
--> statement-breakpoint
CREATE TABLE "technician_subcategory_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL REFERENCES "technician_profiles" ("id") ON DELETE CASCADE,
	"subcategory_id" uuid NOT NULL REFERENCES "sub_service_categories" ("id") ON DELETE RESTRICT,
	"price_paise" integer NOT NULL,
	"is_enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "technician_subcategory_services_price_check" CHECK ("price_paise" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "technician_subcategory_services_pair_unique" ON "technician_subcategory_services" ("technician_id", "subcategory_id");

ALTER TABLE "sub_service_categories" RENAME COLUMN "visit_fee_paise" TO "service_charge_paise";
--> statement-breakpoint
ALTER TABLE "sub_service_categories" RENAME CONSTRAINT "sub_service_categories_visit_fee_check" TO "sub_service_categories_service_charge_check";
--> statement-breakpoint
ALTER TABLE "technician_subcategory_services" DROP COLUMN "price_paise";

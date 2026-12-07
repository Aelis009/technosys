ALTER TABLE "technician_profiles" ADD COLUMN "suspension_reason" text;
--> statement-breakpoint
ALTER TABLE "technician_profiles" ADD COLUMN "pre_suspension_status" "technician_active_status";
--> statement-breakpoint
ALTER TABLE "technician_profiles" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "technician_profiles" ADD COLUMN "archive_reason" text;
--> statement-breakpoint
ALTER TABLE "technician_service_categories" ADD COLUMN "is_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "technician_service_categories" ADD COLUMN "disabled_reason" text;
--> statement-breakpoint
CREATE TABLE "technician_control_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "technician_id" uuid NOT NULL REFERENCES "technician_profiles"("id") ON DELETE restrict,
  "grant_id" uuid REFERENCES "technician_service_categories"("id") ON DELETE restrict,
  "actor_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "action" varchar(30) NOT NULL,
  "reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "technician_control_events_technician_idx" ON "technician_control_events" ("technician_id", "created_at");

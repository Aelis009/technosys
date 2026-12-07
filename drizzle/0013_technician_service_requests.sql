CREATE TABLE "technician_service_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"status" "verification_status" DEFAULT 'pending' NOT NULL,
	"rejection_reason" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "technician_service_requests_review_check" CHECK ((
			"technician_service_requests"."status" = 'pending' AND "technician_service_requests"."reviewed_by" IS NULL AND "technician_service_requests"."reviewed_at" IS NULL AND "technician_service_requests"."rejection_reason" IS NULL
		) OR (
			"technician_service_requests"."status" = 'approved' AND "technician_service_requests"."reviewed_by" IS NOT NULL AND "technician_service_requests"."reviewed_at" IS NOT NULL AND "technician_service_requests"."rejection_reason" IS NULL
		) OR (
			"technician_service_requests"."status" = 'rejected' AND "technician_service_requests"."reviewed_by" IS NOT NULL AND "technician_service_requests"."reviewed_at" IS NOT NULL AND "technician_service_requests"."rejection_reason" IS NOT NULL AND length(trim("technician_service_requests"."rejection_reason")) > 0
		))
);
--> statement-breakpoint
ALTER TABLE "technician_service_requests" ADD CONSTRAINT "technician_service_requests_technician_id_technician_profiles_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_service_requests" ADD CONSTRAINT "technician_service_requests_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_service_requests" ADD CONSTRAINT "technician_service_requests_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "technician_service_requests_pending_unique" ON "technician_service_requests" USING btree ("technician_id","category_id") WHERE "technician_service_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "technician_service_requests_status_created_idx" ON "technician_service_requests" USING btree ("status","created_at");
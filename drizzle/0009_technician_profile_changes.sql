CREATE TABLE "technician_profile_change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"kind" varchar(20) NOT NULL,
	"status" "verification_status" DEFAULT 'pending' NOT NULL,
	"document_url" text,
	"document_public_id" text,
	"account_holder_name" varchar(150),
	"account_number_encrypted" text,
	"account_last_four" varchar(4),
	"ifsc_code" varchar(20),
	"rejection_reason" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "technician_change_payload_check" CHECK ((
			("technician_profile_change_requests"."kind" = 'identity' AND "technician_profile_change_requests"."document_url" IS NOT NULL AND "technician_profile_change_requests"."document_public_id" IS NOT NULL
				AND "technician_profile_change_requests"."account_holder_name" IS NULL AND "technician_profile_change_requests"."account_number_encrypted" IS NULL AND "technician_profile_change_requests"."account_last_four" IS NULL AND "technician_profile_change_requests"."ifsc_code" IS NULL)
			OR ("technician_profile_change_requests"."kind" = 'bank' AND "technician_profile_change_requests"."document_url" IS NULL AND "technician_profile_change_requests"."document_public_id" IS NULL
				AND "technician_profile_change_requests"."account_holder_name" IS NOT NULL AND "technician_profile_change_requests"."account_number_encrypted" IS NOT NULL AND "technician_profile_change_requests"."account_last_four" IS NOT NULL AND "technician_profile_change_requests"."ifsc_code" IS NOT NULL)
		))
);
--> statement-breakpoint
ALTER TABLE "technician_profile_change_requests" ADD CONSTRAINT "technician_profile_change_requests_technician_id_technician_profiles_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_profile_change_requests" ADD CONSTRAINT "technician_profile_change_requests_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "technician_change_one_pending_per_kind" ON "technician_profile_change_requests" USING btree ("technician_id","kind") WHERE "technician_profile_change_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "technician_change_owner_idx" ON "technician_profile_change_requests" USING btree ("technician_id");
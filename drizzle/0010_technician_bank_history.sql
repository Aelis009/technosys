ALTER TABLE "technician_profile_change_requests" ADD COLUMN "previous_account_holder_name" varchar(150);--> statement-breakpoint
ALTER TABLE "technician_profile_change_requests" ADD COLUMN "previous_account_number_encrypted" text;--> statement-breakpoint
ALTER TABLE "technician_profile_change_requests" ADD COLUMN "previous_ifsc_code" varchar(20);
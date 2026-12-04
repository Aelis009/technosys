CREATE TABLE "technician_availability_slots" (
	"technician_id" uuid NOT NULL,
	"availability_date" date NOT NULL,
	"start_hour" smallint NOT NULL,
	CONSTRAINT "technician_availability_owner_date_hour_pk" PRIMARY KEY("technician_id","availability_date","start_hour"),
	CONSTRAINT "technician_availability_start_hour_check" CHECK ("technician_availability_slots"."start_hour" BETWEEN 8 AND 19)
);
--> statement-breakpoint
ALTER TABLE "technician_availability_slots" ADD CONSTRAINT "technician_availability_profile_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician_profiles"("id") ON DELETE cascade ON UPDATE no action;
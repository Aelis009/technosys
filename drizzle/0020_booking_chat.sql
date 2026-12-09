ALTER TABLE "customer_booking_requests" DROP CONSTRAINT "customer_booking_requests_status_check";
--> statement-breakpoint
ALTER TABLE "customer_booking_requests" ADD CONSTRAINT "customer_booking_requests_status_check" CHECK ("status" IN ('searching', 'expired', 'accepted', 'confirmed', 'completed', 'visit_only', 'cancelled'));
--> statement-breakpoint
ALTER TABLE "booking_reservations" ADD COLUMN "chat_thread_id" uuid NOT NULL DEFAULT gen_random_uuid();
--> statement-breakpoint
CREATE INDEX "booking_reservations_technician_idx" ON "booking_reservations" ("technician_id", "slot_date", "slot_hour");
--> statement-breakpoint
CREATE FUNCTION "rotate_booking_chat_thread"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.technician_id IS DISTINCT FROM OLD.technician_id THEN
		NEW.chat_thread_id := gen_random_uuid();
	ELSE
		NEW.chat_thread_id := OLD.chat_thread_id;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "booking_reservations_chat_assignment" BEFORE UPDATE ON "booking_reservations"
	FOR EACH ROW EXECUTE FUNCTION "rotate_booking_chat_thread"();
--> statement-breakpoint
CREATE TABLE "booking_chat_messages" (
	"id" serial PRIMARY KEY,
	"request_id" uuid NOT NULL REFERENCES "booking_reservations" ("request_id") ON DELETE RESTRICT,
	"thread_id" uuid NOT NULL,
	"sender" text NOT NULL,
	"client_message_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "booking_chat_messages_sender_check" CHECK ("sender" IN ('customer', 'technician')),
	CONSTRAINT "booking_chat_messages_body_check" CHECK (char_length(btrim("body")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE INDEX "booking_chat_messages_thread_idx" ON "booking_chat_messages" ("request_id", "thread_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX "booking_chat_messages_client_idx" ON "booking_chat_messages" ("request_id", "thread_id", "sender", "client_message_id");
--> statement-breakpoint
CREATE TABLE "booking_chat_read_positions" (
	"request_id" uuid NOT NULL REFERENCES "booking_reservations" ("request_id") ON DELETE RESTRICT,
	"thread_id" uuid NOT NULL,
	"participant" text NOT NULL,
	"last_read_id" integer NOT NULL,
	CONSTRAINT "booking_chat_read_positions_pk" PRIMARY KEY ("request_id", "thread_id", "participant"),
	CONSTRAINT "booking_chat_read_positions_participant_check" CHECK ("participant" IN ('customer', 'technician')),
	CONSTRAINT "booking_chat_read_positions_cursor_check" CHECK ("last_read_id" > 0)
);

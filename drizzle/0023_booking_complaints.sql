CREATE TABLE booking_complaints (
  request_id uuid PRIMARY KEY REFERENCES customer_booking_requests(id) ON DELETE RESTRICT,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_complaints_message_check CHECK (char_length(btrim(message)) BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE FUNCTION technosys_booking_complaint_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM technosys_publish_live('booking', 'user', customer_id)
  FROM customer_booking_requests WHERE id = NEW.request_id;
  PERFORM technosys_publish_live('admin', 'admin');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER technosys_live_booking_complaint AFTER INSERT ON booking_complaints
  FOR EACH ROW EXECUTE FUNCTION technosys_booking_complaint_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION technosys_booking_review_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM technosys_publish_live('catalog', 'public');
  PERFORM technosys_publish_live('admin', 'admin');
  IF TG_OP = 'DELETE' THEN
    PERFORM technosys_publish_booking('booking', OLD.request_id);
  ELSE
    PERFORM technosys_publish_booking('booking', NEW.request_id);
  END IF;
  RETURN NULL;
END;
$$;

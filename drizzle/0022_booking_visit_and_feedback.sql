ALTER TABLE customer_booking_requests ADD COLUMN arrived_at timestamptz, ADD COLUMN closed_at timestamptz;
--> statement-breakpoint
CREATE TABLE booking_verification_codes (
  request_id uuid NOT NULL REFERENCES customer_booking_requests(id) ON DELETE RESTRICT,
  stage text NOT NULL,
  issue_id uuid NOT NULL,
  code_hash text NOT NULL,
  outcome text,
  attempts smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  sent_at timestamptz,
  CONSTRAINT booking_verification_codes_pk PRIMARY KEY (request_id, stage),
  CONSTRAINT booking_verification_codes_stage_check CHECK ((stage = 'arrival' AND outcome IS NULL) OR (stage = 'completion' AND outcome IS NOT NULL AND outcome IN ('completed', 'visit_only'))),
  CONSTRAINT booking_verification_codes_attempts_check CHECK (attempts BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE booking_reschedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES customer_booking_requests(id) ON DELETE RESTRICT,
  from_date date NOT NULL,
  from_hour smallint NOT NULL,
  to_date date NOT NULL,
  to_hour smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX booking_reschedules_request_idx ON booking_reschedules (request_id, created_at);
--> statement-breakpoint
CREATE TABLE booking_reviews (
  request_id uuid PRIMARY KEY REFERENCES customer_booking_requests(id) ON DELETE RESTRICT,
  rating smallint NOT NULL,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_reviews_rating_check CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT booking_reviews_comment_check CHECK (comment IS NULL OR char_length(comment) BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE FUNCTION technosys_booking_review_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM technosys_publish_live('catalog', 'public');
  IF TG_OP = 'DELETE' THEN
    PERFORM technosys_publish_booking('booking', OLD.request_id);
  ELSE
    PERFORM technosys_publish_booking('booking', NEW.request_id);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER technosys_live_booking_review AFTER INSERT OR UPDATE OR DELETE ON booking_reviews
  FOR EACH ROW EXECUTE FUNCTION technosys_booking_review_change();

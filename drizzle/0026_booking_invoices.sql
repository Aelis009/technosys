CREATE TABLE booking_invoices (
  request_id uuid PRIMARY KEY REFERENCES customer_booking_requests(id) ON DELETE RESTRICT,
  number serial NOT NULL UNIQUE,
  recipient_email varchar(255) NOT NULL,
  customer_name varchar(255),
  customer_phone varchar(20),
  service_name text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise >= 100),
  provider_payment_id varchar(64) NOT NULL,
  issued_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
--> statement-breakpoint
CREATE INDEX booking_invoices_due_idx ON booking_invoices (next_attempt_at, number) WHERE sent_at IS NULL;

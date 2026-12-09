ALTER TABLE booking_payments ADD COLUMN refunded_at timestamptz;
--> statement-breakpoint
ALTER TABLE booking_payments ADD CONSTRAINT booking_payments_refunded_at_check
  CHECK (refunded_at IS NULL OR status = 'refunded');

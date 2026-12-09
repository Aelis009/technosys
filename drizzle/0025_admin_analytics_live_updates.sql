CREATE FUNCTION technosys_admin_analytics_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM technosys_publish_live('analytics', 'admin');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER technosys_analytics_booking
  AFTER INSERT OR DELETE OR UPDATE OF status, closed_at ON customer_booking_requests
  FOR EACH ROW EXECUTE FUNCTION technosys_admin_analytics_change();
--> statement-breakpoint
CREATE TRIGGER technosys_analytics_assignment
  AFTER INSERT OR DELETE OR UPDATE OF confirmed_at, technician_id ON booking_reservations
  FOR EACH ROW EXECUTE FUNCTION technosys_admin_analytics_change();
--> statement-breakpoint
CREATE TRIGGER technosys_analytics_booking_payment
  AFTER INSERT OR DELETE OR UPDATE OF status, captured_at, refunded_at ON booking_payments
  FOR EACH ROW EXECUTE FUNCTION technosys_admin_analytics_change();
--> statement-breakpoint
CREATE TRIGGER technosys_analytics_subscription_purchase
  AFTER INSERT OR DELETE OR UPDATE OF paid_at ON subscription_purchases
  FOR EACH ROW EXECUTE FUNCTION technosys_admin_analytics_change();

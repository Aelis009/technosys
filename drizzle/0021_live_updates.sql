CREATE FUNCTION technosys_publish_live(topic text, audience text, owner uuid DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
	SELECT pg_notify('technosys_live', jsonb_build_object('topic', topic, 'audience', audience, 'owner', owner)::text)
	WHERE audience <> 'user' OR owner IS NOT NULL;
$$;
--> statement-breakpoint
CREATE FUNCTION technosys_publish_technician(topic text, profile_id uuid) RETURNS void
LANGUAGE sql AS $$
	SELECT technosys_publish_live(topic, 'user', user_id)
	FROM technician_profiles WHERE id = profile_id;
$$;
--> statement-breakpoint
CREATE FUNCTION technosys_publish_booking(topic text, booking_id uuid, include_offers boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
	PERFORM technosys_publish_live(topic, 'user', customer_id)
	FROM customer_booking_requests WHERE id = booking_id;
	PERFORM technosys_publish_technician(topic, technician_id)
	FROM booking_reservations WHERE request_id = booking_id;
	IF include_offers THEN
		PERFORM technosys_publish_technician(topic, technician_id)
		FROM technician_booking_offers WHERE request_id = booking_id AND declined_at IS NULL;
	END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION technosys_business_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	row_data jsonb;
	owner_id uuid;
	profile_id uuid;
	booking_id uuid;
BEGIN
	row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
	owner_id := (row_data->>'user_id')::uuid;
	profile_id := (row_data->>'technician_id')::uuid;
	booking_id := (row_data->>'request_id')::uuid;
	CASE TG_TABLE_NAME
		WHEN 'service_categories', 'sub_service_categories' THEN
			PERFORM technosys_publish_live('catalog', 'public');
		WHEN 'subscription_packages' THEN
			PERFORM technosys_publish_live('wallet', 'technician');
			PERFORM technosys_publish_live('admin', 'admin');
		WHEN 'users' THEN
			owner_id := (row_data->>'id')::uuid;
			PERFORM technosys_publish_live('profile', 'user', owner_id);
			PERFORM technosys_publish_live('admin', 'admin');
			IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND (OLD.is_active, OLD.account_type) IS DISTINCT FROM (NEW.is_active, NEW.account_type)) THEN
				PERFORM technosys_publish_live('session', 'user', owner_id);
			END IF;
			IF TG_OP = 'UPDATE' AND (OLD.name, OLD.mobile) IS DISTINCT FROM (NEW.name, NEW.mobile) THEN
				PERFORM technosys_publish_live('booking', 'user', b.customer_id)
				FROM booking_reservations r JOIN customer_booking_requests b ON b.id = r.request_id
				JOIN technician_profiles t ON t.id = r.technician_id
				WHERE t.user_id = owner_id AND r.confirmed_at IS NOT NULL;
				PERFORM technosys_publish_technician('booking', r.technician_id)
				FROM booking_reservations r JOIN customer_booking_requests b ON b.id = r.request_id
				WHERE b.customer_id = owner_id AND r.confirmed_at IS NOT NULL;
			END IF;
		WHEN 'sessions' THEN
			PERFORM technosys_publish_live('session', 'user', owner_id);
		WHEN 'addresses', 'customer_profiles', 'user_roles' THEN
			PERFORM technosys_publish_live('profile', 'user', owner_id);
			PERFORM technosys_publish_live('admin', 'admin');
			IF TG_TABLE_NAME = 'user_roles' THEN
				PERFORM technosys_publish_live('session', 'user', owner_id);
			END IF;
			IF TG_TABLE_NAME = 'addresses' AND EXISTS (SELECT 1 FROM technician_profiles WHERE user_id = owner_id) THEN
				PERFORM technosys_publish_live('supply', 'customer');
			END IF;
		WHEN 'technician_profiles' THEN
			PERFORM technosys_publish_live('profile', 'user', owner_id);
			PERFORM technosys_publish_live('admin', 'admin');
			PERFORM technosys_publish_live('supply', 'customer');
			IF TG_OP = 'UPDATE' AND OLD.archived_at IS DISTINCT FROM NEW.archived_at THEN
				PERFORM technosys_publish_live('session', 'user', owner_id);
			END IF;
		WHEN 'technician_service_categories', 'technician_subcategory_services', 'technician_service_requests',
			'technician_profile_change_requests', 'technician_documents', 'technician_bank_details', 'technician_control_events' THEN
			PERFORM technosys_publish_technician('profile', profile_id);
			PERFORM technosys_publish_live('admin', 'admin');
			IF TG_TABLE_NAME IN ('technician_service_categories', 'technician_subcategory_services') THEN
				PERFORM technosys_publish_live('supply', 'customer');
			END IF;
		WHEN 'technician_availability_slots' THEN
			PERFORM technosys_publish_technician('availability', profile_id);
			PERFORM technosys_publish_live('supply', 'customer');
		WHEN 'subscription_purchases', 'technician_wallets' THEN
			PERFORM technosys_publish_technician('wallet', profile_id);
		WHEN 'customer_booking_requests' THEN
			PERFORM technosys_publish_live('booking', 'user', (row_data->>'customer_id')::uuid);
			PERFORM technosys_publish_booking('booking', (row_data->>'id')::uuid, true);
		WHEN 'technician_booking_offers' THEN
			PERFORM technosys_publish_technician('booking', profile_id);
		WHEN 'booking_reservations' THEN
			PERFORM technosys_publish_booking('booking', booking_id);
			PERFORM technosys_publish_technician('booking', profile_id);
			PERFORM technosys_publish_technician('availability', profile_id);
			PERFORM technosys_publish_live('supply', 'customer');
			IF TG_OP = 'UPDATE' AND OLD.technician_id IS DISTINCT FROM NEW.technician_id THEN
				PERFORM technosys_publish_technician('booking', OLD.technician_id);
				PERFORM technosys_publish_technician('availability', OLD.technician_id);
			END IF;
		WHEN 'booking_payments' THEN
			PERFORM technosys_publish_booking('booking', booking_id);
		WHEN 'booking_chat_messages' THEN
			IF EXISTS (SELECT 1 FROM booking_reservations WHERE request_id = booking_id AND chat_thread_id = (row_data->>'thread_id')::uuid) THEN
				PERFORM technosys_publish_booking('chat', booking_id);
			END IF;
		WHEN 'booking_chat_read_positions' THEN
			IF row_data->>'participant' = 'customer' THEN
				PERFORM technosys_publish_live('chat', 'user', customer_id)
				FROM customer_booking_requests WHERE id = booking_id;
			ELSE
				PERFORM technosys_publish_technician('chat', technician_id)
				FROM booking_reservations WHERE request_id = booking_id AND chat_thread_id = (row_data->>'thread_id')::uuid;
			END IF;
		ELSE NULL;
	END CASE;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE table_name text;
BEGIN
	FOREACH table_name IN ARRAY ARRAY[
		'service_categories', 'sub_service_categories', 'users', 'addresses', 'customer_profiles', 'user_roles',
		'technician_profiles', 'technician_service_categories', 'technician_subcategory_services', 'technician_service_requests',
		'technician_profile_change_requests', 'technician_documents', 'technician_bank_details', 'technician_control_events',
		'technician_availability_slots', 'subscription_packages', 'subscription_purchases', 'technician_wallets',
		'customer_booking_requests', 'technician_booking_offers', 'booking_reservations', 'booking_chat_messages'
	]
	LOOP
		EXECUTE format('CREATE TRIGGER technosys_live_row AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION technosys_business_change()', table_name);
	END LOOP;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER technosys_live_session AFTER UPDATE OF revoked_at ON sessions
	FOR EACH ROW WHEN (OLD.revoked_at IS DISTINCT FROM NEW.revoked_at) EXECUTE FUNCTION technosys_business_change();
--> statement-breakpoint
CREATE TRIGGER technosys_live_session_delete AFTER DELETE ON sessions
	FOR EACH ROW EXECUTE FUNCTION technosys_business_change();
--> statement-breakpoint
CREATE TRIGGER technosys_live_payment AFTER INSERT OR DELETE OR UPDATE OF status, amount_paise, captured_at, provider_order_id, provider_payment_id, provider_refund_id ON booking_payments
	FOR EACH ROW EXECUTE FUNCTION technosys_business_change();
--> statement-breakpoint
CREATE TRIGGER technosys_live_chat_read_insert AFTER INSERT ON booking_chat_read_positions
	FOR EACH ROW EXECUTE FUNCTION technosys_business_change();
--> statement-breakpoint
CREATE TRIGGER technosys_live_chat_read_update AFTER UPDATE ON booking_chat_read_positions
	FOR EACH ROW WHEN (OLD.last_read_id IS DISTINCT FROM NEW.last_read_id) EXECUTE FUNCTION technosys_business_change();

CREATE TABLE technician_emails (
	technician_id uuid NOT NULL REFERENCES technician_profiles(id) ON DELETE CASCADE,
	kind text NOT NULL,
	attempts integer NOT NULL DEFAULT 0,
	next_attempt_at timestamptz NOT NULL DEFAULT now(),
	sent_at timestamptz,
	CONSTRAINT technician_emails_pk PRIMARY KEY (technician_id, kind),
	CONSTRAINT technician_emails_kind_check CHECK (kind IN ('welcome', 'approved'))
);
--> statement-breakpoint
CREATE INDEX technician_emails_due_idx ON technician_emails (next_attempt_at) WHERE sent_at IS NULL;

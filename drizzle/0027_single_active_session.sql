ALTER TABLE sessions ADD COLUMN replaced_by_login boolean NOT NULL DEFAULT false;
--> statement-breakpoint
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY user_id ORDER BY created_at DESC, id DESC
  ) AS position
  FROM sessions
  WHERE revoked_at IS NULL AND expires_at > now()
)
UPDATE sessions
SET revoked_at = now(), replaced_by_login = true
FROM ranked
WHERE sessions.id = ranked.id AND ranked.position > 1;
--> statement-breakpoint
UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND expires_at <= now();
--> statement-breakpoint
CREATE UNIQUE INDEX sessions_one_unrevoked_per_user ON sessions (user_id) WHERE revoked_at IS NULL;

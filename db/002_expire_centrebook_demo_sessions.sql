BEGIN;

ALTER TABLE centrebook_demo_states
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  ALTER COLUMN snapshot DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS centrebook_demo_states_version_check,
  ADD CONSTRAINT centrebook_demo_states_version_check
    CHECK ((version = 0 AND snapshot IS NULL) OR (version > 0 AND snapshot IS NOT NULL));

CREATE INDEX IF NOT EXISTS centrebook_demo_states_expires_at_idx
  ON centrebook_demo_states (expires_at);

COMMIT;

-- Run daily on the demo database to remove expired rows.
-- Keep erase and the request-time expiry checks active between cleanup runs.
-- DELETE FROM centrebook_demo_states WHERE expires_at <= now();

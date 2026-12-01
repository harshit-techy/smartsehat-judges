CREATE TABLE IF NOT EXISTS centrebook_demo_states (
  session_id text PRIMARY KEY CHECK (session_id ~ '^[A-Za-z0-9_-]{43}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  version integer NOT NULL CHECK (version > 0)
);

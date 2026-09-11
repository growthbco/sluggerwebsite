-- Apply before enabling pinned summary refresh. Integration state only;
-- intentionally no backfill, customer contact data, or order mutations.
CREATE TABLE IF NOT EXISTS discord_project_summaries (
  thread_id text NOT NULL,
  project_key text NOT NULL,
  message_id text,
  pinned boolean NOT NULL DEFAULT false,
  create_pending boolean NOT NULL DEFAULT false,
  synced_at timestamptz,
  source_updated_at timestamptz,
  last_error text,
  lock_owner text,
  locked_until timestamptz,
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, project_key)
);

-- Safe when the initial integration-state migration was already applied.
ALTER TABLE discord_project_summaries ADD COLUMN IF NOT EXISTS source_updated_at timestamptz;

-- Independent of payment, customer deadlines and authorization to print.
-- Existing projects read through to their current timing until staff edit them.
CREATE TABLE IF NOT EXISTS designer_schedules (
  project_key text PRIMARY KEY,
  priority text CHECK (priority IN ('standard','pending','rush','priority')),
  mockup_due date,
  print_files_due date,
  revision integer NOT NULL DEFAULT 1,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mockup_due IS NULL OR print_files_due IS NULL OR mockup_due <= print_files_due)
);
ALTER TABLE designer_schedules ENABLE ROW LEVEL SECURITY;

-- A watermark per actual thread and schedule, shared by design/order cards.
CREATE TABLE IF NOT EXISTS discord_designer_notices (
  thread_id text NOT NULL,
  project_key text NOT NULL,
  digest text NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, project_key)
);
ALTER TABLE discord_designer_notices ENABLE ROW LEVEL SECURITY;

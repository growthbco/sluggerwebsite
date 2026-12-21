CREATE TABLE inbox_assignments (
  channel text NOT NULL CHECK (channel IN ('sms', 'email')),
  thread text NOT NULL,
  assignee text,
  due date,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel, thread)
);
--> statement-breakpoint
ALTER TABLE inbox_assignments ENABLE ROW LEVEL SECURITY;

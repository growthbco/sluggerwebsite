CREATE TABLE crm_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL, actor text NOT NULL, action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX crm_activity_email_at ON crm_activity (email, created_at);
--> statement-breakpoint
ALTER TABLE crm_activity ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE crm_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL, record_id uuid NOT NULL,
  production integer NOT NULL CHECK (production >= 0),
  shipping integer NOT NULL CHECK (shipping >= 0),
  other integer NOT NULL CHECK (other >= 0),
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);
--> statement-breakpoint
CREATE UNIQUE INDEX crm_costs_record ON crm_costs (kind, record_id);
--> statement-breakpoint
ALTER TABLE crm_costs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE crm_reminder_claims (
  key text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE crm_reminder_claims ENABLE ROW LEVEL SECURITY;

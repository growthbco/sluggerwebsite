-- Apply before enabling the Calls update. Existing contacts are not backfilled.
ALTER TABLE sms_contacts ADD COLUMN IF NOT EXISTS call_outcome text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS call_dial_results (
  sid text PRIMARY KEY,
  phone text NOT NULL,
  status text NOT NULL CHECK (status IN ('completed','busy','failed','canceled','no-answer')),
  received_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS call_result_phone_idx ON call_dial_results (phone, received_at);
--> statement-breakpoint
ALTER TABLE call_dial_results ENABLE ROW LEVEL SECURITY;

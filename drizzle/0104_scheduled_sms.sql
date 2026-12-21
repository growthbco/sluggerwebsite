CREATE TABLE "scheduled_sms" (
  "id" uuid PRIMARY KEY NOT NULL,
  "phone" text NOT NULL,
  "body" text NOT NULL,
  "media_urls" jsonb NOT NULL,
  "staff" text NOT NULL,
  "send_at" timestamptz NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "detail" text,
  "twilio_sid" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "scheduled_sms_due_idx" ON "scheduled_sms" ("status", "send_at");
--> statement-breakpoint
ALTER TABLE "scheduled_sms" ENABLE ROW LEVEL SECURITY;

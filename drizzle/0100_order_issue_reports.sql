CREATE TABLE "order_issue_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"submission_id" uuid NOT NULL,
	"submission_hash" text NOT NULL,
	"order_reference" text NOT NULL,
	"contact_name" text NOT NULL,
	"email" text NOT NULL,
	"team_name" text,
	"status" text DEFAULT 'new' NOT NULL,
	"submission" jsonb NOT NULL,
	"photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"order_snapshot" jsonb,
	"review_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"policy_version" text NOT NULL,
	"acknowledgment_copy" jsonb NOT NULL,
	"source_hash" text NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" text,
	"internal_notes" text,
	"discord_notified_at" timestamp with time zone,
	CONSTRAINT "order_issue_reports_reference_unique" UNIQUE("reference"),
	CONSTRAINT "order_issue_reports_submission_id_unique" UNIQUE("submission_id")
);
--> statement-breakpoint
CREATE INDEX "order_issue_reports_status_date_idx" ON "order_issue_reports" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "order_issue_reports_order_idx" ON "order_issue_reports" USING btree ("order_reference");--> statement-breakpoint
CREATE INDEX "order_issue_reports_source_date_idx" ON "order_issue_reports" USING btree ("source_hash","submitted_at");

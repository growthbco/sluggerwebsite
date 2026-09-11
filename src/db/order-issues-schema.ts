import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { OrderIssueSubmission } from "@/lib/order-issue-policy";

export type OrderIssuePhoto = { id: string; blobUrl: string; contentType: string };

/** Intake evidence is separate from production orders; filing a case cannot
 * change the roster, refund a payment, or approve a remedy. */
export const orderIssueReports = pgTable("order_issue_reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  reference: text("reference").notNull().unique(),
  submissionId: uuid("submission_id").notNull().unique(),
  submissionHash: text("submission_hash").notNull(),
  orderReference: text("order_reference").notNull(),
  contactName: text("contact_name").notNull(),
  email: text("email").notNull(),
  teamName: text("team_name"),
  status: text("status").notNull().default("new"),
  submission: jsonb("submission").$type<OrderIssueSubmission>().notNull(),
  photos: jsonb("photos").$type<OrderIssuePhoto[]>().notNull().default([]),
  orderSnapshot: jsonb("order_snapshot").$type<Record<string, unknown>>(),
  reviewFlags: jsonb("review_flags").$type<string[]>().notNull().default([]),
  policyVersion: text("policy_version").notNull(),
  acknowledgmentCopy: jsonb("acknowledgment_copy").$type<Record<string, string>>().notNull(),
  sourceHash: text("source_hash").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by"),
  internalNotes: text("internal_notes"),
  discordNotifiedAt: timestamp("discord_notified_at", { withTimezone: true }),
}, (table) => [
  index("order_issue_reports_status_date_idx").on(table.status, table.submittedAt),
  index("order_issue_reports_order_idx").on(table.orderReference),
  index("order_issue_reports_source_date_idx").on(table.sourceHash, table.submittedAt),
]);

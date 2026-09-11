import { boolean, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// Integration state only. No customer/order/payment record is changed when a
// summary is refreshed. A thread lease serializes its design/order summaries.
export const discordProjectSummaries = pgTable("discord_project_summaries", {
  threadId: text("thread_id").notNull(),
  projectKey: text("project_key").notNull(),
  messageId: text("message_id"),
  pinned: boolean("pinned").notNull().default(false),
  createPending: boolean("create_pending").notNull().default(false),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
  lastError: text("last_error"),
  lockOwner: text("lock_owner"),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  revision: integer("revision").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.threadId, table.projectKey] })]);

import { date, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import type { DesignerPriority } from "../lib/designer-schedule";

export const designerSchedules = pgTable("designer_schedules", {
  projectKey: text("project_key").primaryKey(),
  priority: text("priority").$type<DesignerPriority>(),
  mockupDue: date("mockup_due"),
  printFilesDue: date("print_files_due"),
  revision: integer("revision").notNull().default(1),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const discordDesignerNotices = pgTable("discord_designer_notices", {
  threadId: text("thread_id").notNull(),
  projectKey: text("project_key").notNull(),
  digest: text("digest").notNull(),
  revision: integer("revision").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.threadId, table.projectKey] })]);

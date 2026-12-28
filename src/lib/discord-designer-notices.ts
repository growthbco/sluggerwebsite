import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { discordDesignerNotices as notices } from "@/db/designer-schedule-schema";
import { designerBriefText } from "./designer-schedule";
import type { ScheduleContext } from "./designer-schedule-store";
import { sendDesignerScheduleAlert } from "./discord-bot";

/** Called under the existing per-thread lease. One alert per shared schedule,
 * even if both a design and order are pinned in this thread. Never broadcast
 * old priorities on first deployment, or re-alert on routine pin refreshes. */
export async function syncDesignerNotices(threadId: string, updates: Map<string, {
  context: ScheduleContext; reference: string;
}>, deadline: number) {
  if (!updates.size) return true;
  const db = getDb();
  const previous = new Map((await db.select().from(notices).where(eq(notices.threadId, threadId)))
    .map(row => [row.projectKey, row]));
  let ok = true;
  for (const [projectKey, { context, reference }] of updates) {
    if (Date.now() >= deadline) return false;
    const schedule = context.schedule;
    const digest = JSON.stringify([schedule.priority, schedule.mockupDue, schedule.printFilesDue]);
    const last = previous.get(projectKey);
    if (last?.digest === digest) continue;
    const revision = (last?.revision ?? 0) + 1;
    if (last || context.revision > 0) {
      const ref = reference.replace(/[^a-z0-9_ -]/gi, "").slice(0, 80);
      const message = `**Designer schedule updated · ${ref}**\n${designerBriefText(schedule)}`;
      if (!await sendDesignerScheduleAlert(threadId, message, `${projectKey}/${revision}/${digest}`)) {
        ok = false;
        continue;
      }
    }
    await db.insert(notices).values({ threadId, projectKey, digest, revision }).onConflictDoUpdate({
      target: [notices.threadId, notices.projectKey], set: { digest, revision },
    });
  }
  return ok;
}

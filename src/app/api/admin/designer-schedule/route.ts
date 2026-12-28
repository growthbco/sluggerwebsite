import { NextResponse } from "next/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { getScheduleContext, saveSchedule } from "@/lib/designer-schedule-store";
import { refreshDiscordThreadSummaries } from "@/lib/discord-project-summary";

export const runtime = "nodejs";
export const maxDuration = 300;
const target = z.object({
  teamOrderId: z.uuid().optional(),
  designRequestId: z.uuid().optional(),
}).strict();
const oneRecord = (v: z.infer<typeof target>) => Boolean(v.teamOrderId) !== Boolean(v.designRequestId);
const dueDate = z.iso.date().refine(day => !day.startsWith("0000-")).nullable();
const edit = target.extend({
  version: z.string().min(1).max(128),
  priority: z.enum(["standard", "pending", "rush", "priority"]).nullable(),
  mockupDue: dueDate,
  printFilesDue: dueDate,
}).refine(oneRecord);

function error(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}
const conflict = () => error(409, "The schedule changed. Reload it before saving your edits.");
const missing = () => error(404, "Order or design request not found.");

export async function GET(request: Request) {
  const auth = await requireApiRole("production");
  if (!auth.ok) return error(auth.status, "Access denied.");
  const params = new URL(request.url).searchParams;
  const input = target.refine(oneRecord).safeParse(Object.fromEntries(params));
  if (params.size !== 1 || !input.success) return error(400, "Choose one order or design request.");
  if (!dbEnabled()) return error(503, "Database unavailable.");
  try {
    if (auth.session.role === "designer" && input.data.teamOrderId) {
      const [allowed] = await getDb().select({ id: teamOrders.id }).from(teamOrders).where(and(
        eq(teamOrders.id, input.data.teamOrderId), isNull(teamOrders.archivedAt),
        inArray(teamOrders.status, ["paid", "in_production", "shipped"]),
      ));
      if (!allowed) return missing();
    }
    const context = await getScheduleContext(input.data);
    if (!context) return missing();
    return NextResponse.json({ schedule: context.schedule }, { headers: { "Cache-Control": "no-store" } });
  } catch { return error(503, "Could not load the designer schedule."); }
}

export async function POST(request: Request) {
  const auth = await requireApiRole("money");
  if (!auth.ok) return error(auth.status, "Only staff can edit designer schedules.");
  if (!dbEnabled()) return error(503, "Database unavailable.");
  const input = edit.safeParse(await request.json().catch(() => null));
  if (!input.success) return error(400, "Choose one record, a valid priority and valid calendar dates.");
  const { priority, mockupDue, printFilesDue, version, ...target } = input.data;
  if (mockupDue && printFilesDue && mockupDue > printFilesDue) {
    return error(400, "Print files cannot be due before the mockup.");
  }
  try {
    const context = await getScheduleContext(target);
    if (!context) return missing();
    if (context.schedule.version !== version) return conflict();
    if (!await saveSchedule(context, { priority, mockupDue, printFilesDue }, auth.session.name)) return conflict();
    const saved = await getScheduleContext(target);
    if (!saved || saved.key !== context.key || saved.schedule.override !== priority ||
      saved.schedule.mockupDue !== mockupDue || saved.schedule.printFilesDue !== printFilesDue) return conflict();
    const { threadIds, schedule } = saved;
    if (!threadIds.length) return NextResponse.json({
      schedule, synced: false, message: "Saved. The schedule will appear in Discord when a thread is linked.",
    });
    const results = await Promise.allSettled(threadIds.map(id => refreshDiscordThreadSummaries(id)));
    const synced = results.every(result => result.status === "fulfilled" && result.value.ok);
    return NextResponse.json({ schedule, synced, message: synced
      ? "Saved and synced to Discord."
      : "Saved. Discord could not confirm every update. Check the thread and retry sync." });
  } catch { return error(503, "Could not confirm the schedule change. Reload to check the saved dates."); }
}

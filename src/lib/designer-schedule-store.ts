import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { designRequests as designs, teamOrders as orders } from "@/db/schema";
import { designerSchedules as schedules } from "@/db/designer-schedule-schema";
import { automaticPriority, type DesignerPriority, type DesignerSchedule } from "./designer-schedule";

type Lookup = { teamOrderIds?: string[]; designRequestIds?: string[] };
export type ScheduleTarget = { teamOrderId?: string; designRequestId?: string };
export type ScheduleContext = {
  key: string;
  revision: number;
  schedule: DesignerSchedule;
  threadIds: string[];
  updatedAt?: Date;
};

/** The first order and its originating design share a single schedule, even
 * across two threads. Reorders and separate coach orders get their own dates.
 * Look up siblings even for a one-row request so pagination cannot change scope. */
export async function loadScheduleContexts({ teamOrderIds = [], designRequestIds = [] }: Lookup) {
  const records = new Map<string, ScheduleContext>();
  if (!teamOrderIds.length && !designRequestIds.length) return records;
  const db = getDb();
  const links = db.select({ id: orders.designRequestId }).from(orders).where(inArray(orders.id, teamOrderIds));
  const matchesDesign = (col: typeof designs.id | typeof orders.designRequestId) => or(
    designRequestIds.length ? inArray(col, designRequestIds) : undefined,
    teamOrderIds.length ? inArray(col, links) : undefined,
  );
  const [orderRows, designRows] = await Promise.all([
    db.select({
      id: orders.id, reference: orders.reference, designId: orders.designRequestId, threadId: orders.discordThreadId,
      turnaroundTier: orders.turnaroundTier, rushShipping: orders.rushShipping,
      priorityFeeCents: orders.priorityFeeCents, manualEntryAt: orders.manualEntryAt,
      timelineStartAt: orders.timelineStartAt, invoicePaidAt: orders.invoicePaidAt, depositPaidAt: orders.depositPaidAt,
      serviceLevel: sql<string | null>`${orders.specSnapshot} ->> 'serviceLevel'`,
    }).from(orders).where(or(inArray(orders.id, teamOrderIds), matchesDesign(orders.designRequestId)))
      .orderBy(asc(orders.createdAt), asc(orders.id)),
    db.select({ id: designs.id, reference: designs.reference, threadId: designs.discordThreadId, rush: designs.rush, rushApprovedAt: designs.rushApprovedAt })
      .from(designs).where(matchesDesign(designs.id)),
  ]);
  const keys = [...orderRows.map(row => "order:" + row.id), ...designRows.map(row => "design:" + row.id)];
  if (!keys.length) return records;
  const stored = new Map((await db.select().from(schedules).where(inArray(schedules.projectKey, keys))).map(row => [row.projectKey, row]));
  const byDesign = new Map(designRows.map(row => [row.id, row]));
  const paired = new Set<string>();
  function add(order?: typeof orderRows[number], design?: typeof designRows[number]) {
    // If a standalone order was scheduled before linking, retain its schedule
    // unless there was already a schedule on the destination design.
    const orderKey = order && "order:" + order.id;
    const designKey = design && "design:" + design.id;
    const key = designKey && (stored.has(designKey) || !orderKey || !stored.has(orderKey)) ? designKey : orderKey!;
    const row = stored.get(key);
    const automatic = automaticPriority({
      order: order && { ...order, specSnapshot: { serviceLevel: order.serviceLevel } },
      design,
    });
    const revision = row?.revision ?? 0;
    const fallback = order?.designId ? byDesign.get(order.designId)?.threadId : null;
    const threadIds = [...new Set([order?.threadId ?? fallback, design?.threadId].filter((id): id is string => !!id && /^\d{15,20}$/.test(id)))];
    const schedule: DesignerSchedule = {
      version: `${key}:${revision}:${automatic}`, automatic, priority: row?.priority ?? automatic,
      override: row?.priority ?? null, mockupDue: row?.mockupDue ?? null, printFilesDue: row?.printFilesDue ?? null,
      linked: Boolean(design && order), discordLinked: threadIds.length > 0,
    };
    const ctx = { key, schedule, revision, threadIds, updatedAt: row?.updatedAt };
    if (order) records.set(order.id, { ...ctx, schedule: { ...schedule, linkedReference: design?.reference } });
    if (design) {
      records.set(design.id, { ...ctx, schedule: { ...schedule, linkedReference: order?.reference } });
      paired.add(design.id);
    }
  }
  for (const order of orderRows) add(order, order.designId && !paired.has(order.designId) ? byDesign.get(order.designId) : undefined);
  for (const design of designRows) if (!paired.has(design.id)) add(undefined, design);
  return records;
}

export async function loadDesignerSchedules(ids: Lookup) {
  const records = await loadScheduleContexts(ids);
  return new Map([...records].map(([id, context]) => [id, context.schedule]));
}

export async function getScheduleContext({ teamOrderId, designRequestId }: ScheduleTarget) {
  const id = teamOrderId ?? designRequestId;
  if (!id || (teamOrderId && designRequestId)) return null;
  const rows = await loadScheduleContexts(teamOrderId ? { teamOrderIds: [id] } : { designRequestIds: [id] });
  return rows.get(id) ?? null;
}

export async function getDesignerSchedule(input: ScheduleTarget) {
  return (await getScheduleContext(input))?.schedule ?? null;
}

type Edit = { priority: DesignerPriority | null; mockupDue: string | null; printFilesDue: string | null };

/** Compare and swap on the shared row. Never overwrite an edit from the other dashboard. */
export async function saveSchedule(ctx: ScheduleContext, edit: Edit, staffName: string): Promise<boolean> {
  const { key, revision, schedule } = ctx;
  if (schedule.override === edit.priority && schedule.mockupDue === edit.mockupDue && schedule.printFilesDue === edit.printFilesDue) return true;
  const values = { ...edit, updatedBy: staffName, updatedAt: new Date(), revision: revision + 1 };
  const db = getDb();
  const saved = revision === 0
    ? await db.insert(schedules).values({ projectKey: key, ...values }).onConflictDoNothing().returning()
    : await db.update(schedules).set(values).where(and(eq(schedules.projectKey, key), eq(schedules.revision, revision))).returning();
  return saved.length === 1;
}

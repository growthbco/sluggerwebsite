import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { crmActivity as events, designRequests, teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { retryTarget } from "@/lib/order-email-retry";
import { retryNotificationEmail } from "@/lib/order-notification";

export const runtime = "nodejs";
const schema = z.strictObject({ teamOrderId: z.uuid(), eventId: z.uuid() });
const failure = (status: number, error: string) => Response.json({ error }, { status });
const stale = () => failure(409, "This email is no longer eligible. Refresh the order and check its history.");

export async function POST(req: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return failure(gate.status, "Staff access required.");
  if (!dbEnabled()) return failure(503, "Database unavailable.");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400, "Choose one order and email.");
  const { teamOrderId, eventId } = parsed.data;
  const db = getDb();
  try {
    const [order] = await db.select().from(teamOrders).where(eq(teamOrders.id, teamOrderId)).limit(1);
    const [event] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!order || !event) return stale();
    const [design] = order.designRequestId
      ? await db.select().from(designRequests).where(eq(designRequests.id, order.designRequestId)).limit(1) : [];
    const target = retryTarget(order, design ?? null, event);
    if (!target) return stale();
    const { proof, detail, recipient } = target;
    const acceptedAction = proof ? "Proof email accepted" : "Receipt email accepted";
    const [latest] = await db.select({ id: events.id }).from(events).where(and(
      inArray(events.action, [event.action, acceptedAction]),
      proof ? eq(sql`${events.detail}->>'designRequestId'`, order.designRequestId!)
        : and(eq(sql`${events.detail}->>'teamOrderId'`, order.id), eq(sql`${events.detail}->>'stage'`, detail.stage)),
    )).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
    if (latest?.id !== event.id) return stale();

    // Single claim per attempt even with two tabs. If the process drops after
    // sending, leave the claim for reconciliation instead of risking a duplicate.
    const [claim] = await db.update(events)
      .set({ detail: { ...detail, retryClaim: new Date().toISOString(), retriedBy: gate.session.name } })
      .where(and(eq(events.id, event.id), eq(events.action, event.action),
        sql`${events.detail}->>'retryClaim' IS NULL`)).returning({ id: events.id });
    if (!claim) return stale();
    const sent = await retryNotificationEmail(order, design ?? null, event.action, detail);
    await db.insert(events).values({
      email: recipient, actor: gate.session.name, action: sent ? acceptedAction : event.action,
      detail: { ...detail, retryOf: event.id },
    });
    if (!sent) return failure(502, "Email acceptance is still unconfirmed. Check the provider before retrying.");
    return Response.json({ ok: true });
  } catch {
    return failure(503, "Could not confirm this attempt. Check the provider and order history before retrying.");
  }
}

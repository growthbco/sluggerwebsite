import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { scheduledSms as queue } from "@/db/schema";
import { requireApiRole, type AdminSession } from "@/lib/admin-auth";
import { needsTextReview, TEXT_LIMIT } from "@/lib/customer-text-review";
import { contactBlocked, mediaAvailable, schedulingEnabled } from "@/lib/scheduled-sms";
import { smsEnabled, toE164 } from "@/lib/sms";
import { shopDate } from "@/lib/sms-time";

export const runtime = "nodejs";

const payload = z.object({
  id: z.string().uuid(),
  phone: z.string().max(40),
  name: z.string().trim().max(80).optional(),
  channel: z.literal("sms"),
  body: z.string().trim().max(TEXT_LIMIT),
  mediaUrls: z.array(z.string().max(2048)).max(10),
  sendAt: z.string(),
  wordingReviewed: z.boolean().optional(),
}).strict();

function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

async function access() {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) return error("Access denied.", gate.status);
  if (!dbEnabled()) return error("Database unavailable.", 503);
  return gate.session;
}

function scope(session: AdminSession) {
  return session.role === "designer" ? eq(queue.staff, session.name) : undefined;
}

export async function GET() {
  const session = await access();
  if (session instanceof Response) return session;
  // Preview and production may share a database. A disabled release must
  // work before migration and must not expose the production outbox.
  if (!schedulingEnabled()) {
    return Response.json({ messages: [], enabled: false }, { headers: { "Cache-Control": "no-store" } });
  }
  const messages = await getDb().select({
    id: queue.id, phone: queue.phone, body: queue.body, mediaUrls: queue.mediaUrls,
    staff: queue.staff, sendAt: queue.sendAt, status: queue.status, detail: queue.detail,
  }).from(queue).where(and(scope(session), inArray(queue.status, ["pending", "sending", "failed", "unknown"])))
    .orderBy(asc(queue.sendAt));
  return Response.json({ messages, enabled: smsEnabled() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const session = await access();
  if (session instanceof Response) return session;
  if (!schedulingEnabled() || !smsEnabled()) return error("Scheduled texting is disabled.", 503);

  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Check the SMS, date and attachments. Use up to 1,500 characters and 10 images.");
  const { id, body, mediaUrls, name, wordingReviewed } = parsed.data;
  const phone = toE164(parsed.data.phone);
  if (!phone) return error("Enter a valid US phone number.");
  if (!body && !mediaUrls.length) return error("Enter a message or attach an image.");
  if (body && needsTextReview(session) && !wordingReviewed) return error("Review the message before scheduling.", 409);
  const sendAt = shopDate(parsed.data.sendAt);
  if (!sendAt || sendAt.getTime() <= Date.now()) return error("Choose a future Eastern time outside the daylight saving changeover.");
  if (await contactBlocked(phone)) return error("This contact is blocked.", 409);
  if (!await mediaAvailable(mediaUrls)) return error("Check all attachments. Use uploaded images totaling 5 MB or less.");

  // Commit a new contact name only with a successful enqueue. Use database
  // time here too, since validating attachments might cross the chosen minute.
  const db = getDb();
  const { rows } = await db.execute<{id: string}>(sql`
    WITH queued AS (
      INSERT INTO scheduled_sms (id, phone, body, media_urls, staff, send_at)
      SELECT ${id}::uuid, ${phone}, ${body}, ${JSON.stringify(mediaUrls)}::jsonb, ${session.name}, ${sendAt.toISOString()}::timestamptz
      WHERE ${sendAt.toISOString()}::timestamptz > now()
      ON CONFLICT (id) DO NOTHING RETURNING id, phone
    ), named AS (
      INSERT INTO sms_contacts (phone, name)
      SELECT phone, ${name || ""} FROM queued WHERE ${Boolean(name)}
      ON CONFLICT (phone) DO UPDATE SET name=excluded.name
    )
    SELECT id FROM queued`);
  if (!rows.length) {
    const [prior] = await db.select().from(queue).where(eq(queue.id, id));
    if (!prior || prior.status !== "pending" || prior.staff !== session.name || prior.phone !== phone
      || prior.body !== body || prior.sendAt.getTime() !== sendAt.getTime()
      || JSON.stringify(prior.mediaUrls) !== JSON.stringify(mediaUrls)) {
      return error("Schedule not confirmed. Check Scheduled texts before trying again.", 409);
    }
  }
  return Response.json({ scheduled: { id, phone, sendAt } }, { status: 202 });
}

export async function DELETE(req: Request) {
  const session = await access();
  if (session instanceof Response) return session;
  if (!schedulingEnabled()) return error("Scheduled texting is disabled.", 503);
  const parsed = z.object({ id: z.string().uuid(), action: z.enum(["cancel", "dismiss"]) }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Invalid request.");
  const { id, action } = parsed.data;
  const cancel = action === "cancel";
  const [row] = await getDb().update(queue)
    .set({ status: cancel ? "cancelled" : "dismissed", updatedAt: new Date() })
    .where(and(eq(queue.id, id), scope(session),
      cancel ? eq(queue.status, "pending") : inArray(queue.status, ["failed", "unknown"])))
    .returning({ id: queue.id });
  return row ? Response.json({ ok: true }) : error("Message already changed. Check its status.", 409);
}

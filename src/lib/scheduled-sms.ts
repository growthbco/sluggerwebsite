import { head } from "@vercel/blob";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { scheduledSms as queue, smsContacts } from "@/db/schema";
import { sendSms } from "./sms";

export function schedulingEnabled() {
  return process.env.SCHEDULED_SMS_ENABLED === "true" && Boolean(process.env.CRON_SECRET)
    && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production");
}

// Only accept existing images in the same store and namespace as the two
// composers. Check again at dispatch in case an attachment has disappeared.
export async function mediaAvailable(urls: string[]) {
  if (urls.length > 10 || urls.some(url =>
    !/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/sms-media\/[^\s?#\\]+$/i.test(url)
    || !new URL(url).pathname.startsWith("/sms-media/"))) return false;
  try {
    const files = await Promise.all(urls.map(url => head(url, { abortSignal: AbortSignal.timeout(6000) })));
    return files.every((file, i) => file.url === urls[i] && file.pathname.startsWith("sms-media/")
      && /^image\/(jpeg|png|webp|gif)$/.test(file.contentType) && file.size > 0)
      && files.reduce((bytes, file) => bytes + file.size, 0) <= 5 * 1024 * 1024;
  } catch {
    return false;
  }
}

export async function contactBlocked(phone: string) {
  const [contact] = await getDb().select({
    blocked: smsContacts.doNotCallAt, status: smsContacts.followUpStatus,
  }).from(smsContacts).where(eq(smsContacts.phone, phone));
  return Boolean(contact?.blocked || contact?.status === "do_not_call");
}

async function finish(id: string, detail: string, status = "failed") {
  await getDb().update(queue).set({ status, detail, updatedAt: new Date() })
    .where(and(eq(queue.id, id), eq(queue.status, "sending")));
}

// Claim one at a time. A cancellation and a worker cannot both win, even if
// cron invocations overlap. Never replay a claim with an unknown outcome.
async function dispatchOne() {
  const db = getDb();
  const { rows: [job] } = await db.execute<{ id: string; phone: string; body: string; media_urls: string[] }>(sql`
    UPDATE scheduled_sms SET status='sending', updated_at=now()
    WHERE id = (
      SELECT id FROM scheduled_sms WHERE status='pending' AND send_at <= now()
        AND send_at >= now() - interval '15 minutes'
      ORDER BY send_at, created_at LIMIT 1 FOR UPDATE SKIP LOCKED
    ) AND status='pending'
    RETURNING id, phone, body, media_urls`);
  if (!job) return false;

  if (!await mediaAvailable(job.media_urls)) {
    await finish(job.id, "Attachment unavailable. Nothing sent.");
  } else if (await contactBlocked(job.phone)) {
    await finish(job.id, "Contact blocked. Nothing sent.");
  } else {
    const result = await sendSms(job.phone, job.body, "sms", job.media_urls, AbortSignal.timeout(12000));
    if (!result.ok || !result.sid) {
      await finish(job.id, "Send unconfirmed. Check Twilio before trying again.", "unknown");
    } else {
      // Commit provider acceptance and the visible message in one statement.
      await db.execute(sql`
        WITH accepted AS (
          UPDATE scheduled_sms SET status='sent', twilio_sid=${result.sid}, updated_at=now()
          WHERE id=${job.id} AND status='sending' RETURNING *
        )
        INSERT INTO sms_messages (phone, direction, channel, body, media_count, media_urls, staff, twilio_sid)
        SELECT phone, 'out', 'sms', body, jsonb_array_length(media_urls), media_urls, staff, twilio_sid FROM accepted`);
    }
  }
  return true;
}

export async function dispatchScheduledSms() {
  const db = getDb();
  // An outage must not turn a morning appointment into a late-night text.
  await db.execute(sql`
    UPDATE scheduled_sms SET
      status=CASE WHEN status='pending' THEN 'failed' ELSE 'unknown' END,
      detail=CASE WHEN status='pending' THEN 'Missed send time. Nothing sent.'
                  ELSE 'Interrupted send. Check Twilio before trying again.' END,
      updated_at=now()
    WHERE (status='pending' AND send_at < now() - interval '15 minutes')
       OR (status='sending' AND updated_at < now() - interval '5 minutes')`);
  const until = Date.now() + 30000;
  let processed = 0;
  while (processed < 25 && Date.now() < until && await dispatchOne()) processed++;
  return processed;
}

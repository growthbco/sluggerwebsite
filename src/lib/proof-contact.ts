import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { toE164 } from "@/lib/sms";

type Contact = {
  id: string;
  contactEmail: string | null;
  contactPhone: string | null;
  proofSentAt: Date | null;
};

export type ReplySignal = { email: string; at: number; reference?: string };

// Only an incoming message after this batch counts. An outgoing acknowledgment,
// a scheduled reminder or an internal note must never clear the customer's reply.
export async function protectedProofIds(rows: readonly Contact[]): Promise<Set<string>> {
  const targets = rows.flatMap(row => row.proofSentAt ? [{
    id: row.id,
    phone: toE164(row.contactPhone),
    email: row.contactEmail?.trim().toLowerCase() || null,
    sent: row.proofSentAt.toISOString(),
  }] : []);
  if (!targets.length) return new Set();
  const result = await getDb().execute(sql`
    select p.id from jsonb_to_recordset(${JSON.stringify(targets)}::jsonb)
      as p(id text, phone text, email text, sent timestamptz)
    where exists (
      select 1 from sms_messages s where s.phone=p.phone and s.direction='in' and s.created_at>p.sent
    ) or exists (
      select 1 from crm_activity a where a.email=p.email and a.created_at>p.sent
        and a.action='Outside proof reply' and a.detail->>'designRequestId'=p.id
    )
  `);
  return new Set(result.rows.map(row => String(row.id)));
}

// Gmail is owner-session only. Use dates seen during an authenticated inbox
// read, even if our reply is now the newest item. Persist no email content,
// thread IDs, attachments or grant. A new proof starts a new review period.
export async function recordGmailReplies(replies: ReplySignal[]) {
  const signals = replies.flatMap(r => r.email && r.at > 0 && r.at <= Date.now()
    ? [{ email: r.email.trim().toLowerCase(), at: new Date(r.at).toISOString(), ref: r.reference || null }]
    : []);
  if (!signals.length) return;
  await getDb().execute(sql`
    with matches as (
      select d.id, r.email, max(r.at) as reply_at
      from jsonb_to_recordset(${JSON.stringify(signals)}::jsonb) as r(email text, at timestamptz, ref text)
      join design_requests d on lower(trim(d.contact_email))=r.email
        and (r.ref is null or r.ref=d.reference)
      where d.status='proof_sent' and d.archived_at is null and d.proof_sent_at < r.at
      group by d.id, r.email
    )
    insert into crm_activity (email,actor,action,detail,created_at)
      select m.email,'Gmail','Outside proof reply',jsonb_build_object('designRequestId',m.id),m.reply_at
      from matches m where not exists (
        select 1 from crm_activity a where a.email=m.email and a.action='Outside proof reply'
          and a.detail->>'designRequestId'=m.id::text and a.created_at>=m.reply_at
      )
  `);
}

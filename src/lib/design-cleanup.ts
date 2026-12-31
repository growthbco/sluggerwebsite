import { sql } from "drizzle-orm";
import { getDb } from "@/db";

export const CLEANUP_NOTE = "Completed automatically · paid, delivered and quiet for 60 days";
export type ArchiveCandidate = {
  id: string; orderId: string; reference: string; orderRef: string; email: string;
  thread: string; shipped: string; delivered: string; version: string; orderVersion: string;
};

// Missing evidence or an unavailable integration must never imply completion.
// Dashboard, preview, and the final conditional UPDATE use the same predicates.
// Only unambiguous, one-design / one-order projects can leave Active.
function groups(id?: string) {
  return sql`
    with pairs as materialized (
      select d.id, d.reference, o.id as oid, o.reference as oref,
        lower(trim(d.contact_email)) as email, d.discord_thread_id as thread,
        right(regexp_replace(d.contact_phone,'[^0-9]','','g'),10) as phone,
        d.updated_at as version, o.updated_at as order_version,
        o.shipped_at as shipped, o.delivered_at as delivered,
        coalesce(o.shipped_at,d.approved_at) as milestone,
        d.status='ordered' as completed,
        greatest(d.updated_at,o.updated_at,d.created_at,o.created_at,d.approved_at,d.ordered_at,
          o.invoice_paid_at,o.delivered_at,d.proof_sent_at,d.followed_up_at,d.last_follow_up_at,
          o.print_file_verified_at,o.last_invoice_reminder_at,o.reorder_prompted_at,
          o.review_requested_at,o.referral_prompted_at,o.delivery_notice_sent_at) as touched
      from design_requests d join team_orders o on o.design_request_id=d.id
      where d.archived_at is null and o.archived_at is null and nullif(d.archived_note,'') is null
        ${id ? sql`and d.id=${id}::uuid` : sql``}
        and d.status in ('approved','ordered')
        and d.updated_at is not null and o.updated_at is not null
        and d.approved_at is not null
        and nullif(trim(d.contact_email),'') is not null
        and lower(trim(d.contact_email))=lower(trim(o.contact_email))
        and (nullif(trim(o.contact_phone),'') is null or
          right(regexp_replace(o.contact_phone,'[^0-9]','','g'),10)=right(regexp_replace(d.contact_phone,'[^0-9]','','g'),10))
        and (o.discord_thread_id is null or o.discord_thread_id=d.discord_thread_id)
        and (d.follow_up_snoozed_until is null or d.follow_up_snoozed_until<now())
        and (d.needed_by is null or d.needed_by::date < current_date)
        and (o.requested_in_hand_at is null or o.requested_in_hand_at::date < current_date)
        and (o.promised_in_hand_at is null or o.promised_in_hand_at::date < current_date)
        and not exists (select 1 from team_orders t where t.id<>o.id and
          (t.design_request_id=d.id or t.discord_thread_id=d.discord_thread_id))
        and not exists (select 1 from design_requests x where x.id<>d.id and x.discord_thread_id=d.discord_thread_id)
        and not exists (select 1 from teams t where t.design_request_id=d.id or t.store_thread_id=d.discord_thread_id)
        and not exists (select 1 from discord_vendor_threads v where v.old_thread_id::text=d.discord_thread_id or v.new_thread_id::text=d.discord_thread_id)
        and not exists (select 1 from designer_schedules s where s.project_key in ('design:'||d.id,'order:'||o.id)
          and (s.updated_at>=now()-interval '60 days' or s.mockup_due>=current_date or s.print_files_due>=current_date))
        and not exists (select 1 from team_order_addons a where a.team_order_id=o.id)
        and (
          (d.status='approved' and o.status='collecting' and o.submitted_at is null
           and o.deposit_paid_at is null and o.invoice_paid_at is null and o.quoted_total_cents is null
           and o.invoice_url is null and o.full_invoice_url is null and o.balance_invoice_url is null
           and o.shipped_at is null and o.delivered_at is null and o.roster_file_url is null
           and not exists (select 1 from team_order_roster r where r.team_order_id=o.id))
          or (d.status='ordered' and o.status='shipped' and o.invoice_paid_at is not null
           and o.shipped_at is not null and o.delivered_at>=o.shipped_at
           and o.delivered_at<now()-interval '7 days' and not o.self_entry_open
           and (d.updated_at<=o.delivered_at or d.updated_at<now()-interval '60 days')
           and coalesce(jsonb_array_length(o.additional_shipments),0)=0)
        )
        and not exists (select 1 from jsonb_array_elements(coalesce(d.messages,'[]')) m
          where m->>'at' is null or (m->>'at')::timestamptz>=coalesce(o.shipped_at,d.approved_at))
        and not exists (select 1 from jsonb_array_elements(coalesce(d.change_requests,'[]')) c
          where c->>'at' is null or (c->>'at')::timestamptz>=d.approved_at)
    ), candidates as (
      select p.*, (p.touched<now()-interval '60 days' and p.completed
        and not exists (select 1 from sms_messages recent where recent.created_at>=now()-interval '60 days'
          and right(regexp_replace(recent.phone,'[^0-9]','','g'),10)=p.phone)
        and p.thread ~ '^[0-9]{15,22}$' and p.phone ~ '^[0-9]{10}$'
        and p.phone not in ('0000000000','1111111111','1234567890','9999999999')) as ready
      from pairs p
      where (p.completed or p.touched<now()-interval '60 days')
        and not exists (select 1 from order_issue_reports i where upper(trim(i.order_reference)) in (p.oref,p.reference)
          or lower(trim(i.email))=p.email)
        and not exists (select 1 from team_orders t where t.id<>p.oid and t.archived_at is null and t.status<>'cancelled'
          and (lower(trim(t.contact_email))=p.email or right(regexp_replace(t.contact_phone,'[^0-9]','','g'),10)=p.phone))
        and not exists (select 1 from design_requests x where x.id<>p.id and x.archived_at is null and x.status<>'cancelled'
          and (lower(trim(x.contact_email))=p.email or right(regexp_replace(x.contact_phone,'[^0-9]','','g'),10)=p.phone))
        and not exists (select 1 from custom_invoices i where lower(trim(i.customer_email))=p.email
          and (i.status<>'paid' or i.created_at>=p.milestone or i.paid_at>=p.milestone))
        and not exists (select 1 from orders x where x.archived_at is null
          and (lower(trim(x.customer_email))=p.email or right(regexp_replace(x.customer_phone,'[^0-9]','','g'),10)=p.phone)
          and (x.status::text not in ('cancelled','shipped') or x.created_at>=p.milestone))
        and not exists (select 1 from inbox_assignments a
          where (a.thread in (p.id::text,p.oid::text) or (a.channel='sms' and right(regexp_replace(a.thread,'[^0-9]','','g'),10)=p.phone))
          and (a.due is not null or a.assignee is not null or a.updated_at>=now()-interval '60 days'))
        and not exists (select 1 from crm_activity a where lower(trim(a.email))=p.email
          and (a.created_at>=least(p.milestone,now()-interval '60 days') or a.detail ? 'previousPhone'))
        and not exists (select 1 from voice_calls v where v.started_at>=least(p.milestone,now()-interval '60 days')
          and right(regexp_replace(v.caller_phone,'[^0-9]','','g'),10)=p.phone)
        and not exists (select 1 from scheduled_sms s where s.status not in ('cancelled','canceled','sent')
          and right(regexp_replace(s.phone,'[^0-9]','','g'),10)=p.phone)
        and not exists (select 1 from sms_contacts c where right(regexp_replace(c.phone,'[^0-9]','','g'),10)=p.phone
          and (c.next_follow_up_at is not null or c.follow_up_status in ('active','scheduled','needs_gary')
            or c.call_outcome in ('callback','restore') or c.follow_up_updated_at>=now()-interval '60 days'))
        and not exists (select 1 from sms_messages s where right(regexp_replace(s.phone,'[^0-9]','','g'),10)=p.phone
          and ((not p.completed and s.created_at>=now()-interval '60 days') or (s.created_at>=p.milestone
            and (s.direction<>'out' or coalesce(s.staff,'') not in ('System','Auto follow-up')
              or s.body not like '%Reply STOP%'))))
    )`;
}

export async function loadDesignGroups() {
  const result = await getDb().execute(sql`${groups()}
    select id,completed,ready from candidates`);
  return new Map(result.rows.map(row => [String(row.id), {
    group: row.completed ? "completed" as const : "review" as const,
    ready: row.ready === true,
  }]));
}

export async function archiveCandidates() {
  const rows = await getDb().execute(sql`${groups()}
    select id,oid as "orderId",reference,oref as "orderRef",email,thread,shipped::text,delivered::text,
      version::text,order_version::text as "orderVersion"
    from candidates where ready order by delivered, id`);
  return rows.rows as ArchiveCandidate[];
}

// Re-evaluate local signals in the write, and match the exact versions and identities
// that passed the Gmail and Discord reads. Only the two reversible archive fields change.
export async function archiveIfStillQuiet(c: ArchiveCandidate) {
  const result = await getDb().execute(sql`${groups(c.id)}
    update design_requests d set archived_at=now(),archived_note=${CLEANUP_NOTE}
    from candidates p where p.ready and d.id=p.id and d.archived_at is null
      and d.updated_at=${c.version}::timestamptz and p.oid=${c.orderId}::uuid
      and p.order_version=${c.orderVersion}::timestamptz and p.reference=${c.reference}
      and p.oref=${c.orderRef} and p.thread=${c.thread} and p.email=${c.email}
      and p.shipped=${c.shipped}::timestamptz and p.delivered=${c.delivered}::timestamptz
    returning d.id`);
  return result.rows.length === 1;
}

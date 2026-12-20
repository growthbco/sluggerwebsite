import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { snapshot } from "./admin-customer-edit";

const email = z.string().trim().toLowerCase().max(320).min(1);
const revision = z.string().min(1).max(100000);
const amount = z.number().int().min(0).max(1000000000);
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("profile"), email }),
  z.strictObject({ action: z.literal("reminders"), email, paused: z.boolean() }),
  z.strictObject({ action: z.literal("cost"), email, kind: z.enum(["team","shop","design","invoice"]),
    id: z.uuid(), production: amount, shipping: amount, other: amount, revision: z.uuid().nullable() }),
  z.strictObject({ action: z.literal("merge"), email: email.pipe(z.email()), source: email,
    version: revision, sourceVersion: revision, confirmed: z.literal(true) }),
]);
export type Command = z.infer<typeof command>;

export type LedgerRow = {
  kind: "team" | "shop" | "design" | "invoice";
  id: string; reference: string; label: string; status: string; at: string;
  revenue: number; production: number | null; shipping: number | null; other: number | null;
  revision: string | null; payments: {label:string; cents:number; at:string|null}[];
  reminders: number; lastReminder: string | null;
};
export type Activity = {actor:string; action:string; at:string; summary:string};
export type Conversation = {at:string; phone:string|null; channel:string; author:string; body:string; id:string|null};
export type ProfileDetail = {
  ledger: LedgerRow[]; history: Activity[]; messages: Conversation[]; paused: boolean;
  credit: number; owner: boolean; name: string; phone: string; version: string;
};

export function paused(email: string) {
  return sql`coalesce((SELECT action = 'Reminders paused' FROM crm_activity
    WHERE email=${email} AND action IN ('Reminders paused','Reminders resumed')
    ORDER BY created_at DESC,id DESC LIMIT 1),false)`;
}

export function ledger(email: string) {
  return sql`WITH jobs AS (
    SELECT 'team' AS kind, t.id, t.reference, t.team_name AS label, t.status::text AS status,
      t.created_at AS at, t.designer_cost_cents AS production, t.invoice_reminders_sent AS reminders,
      t.last_invoice_reminder_at AS "lastReminder", t.shipping_charged_cents AS freight,
      CASE WHEN t.deposit_paid_at IS NOT NULL THEN coalesce(t.deposit_cents, round(coalesce(t.quoted_total_cents,0)/2.0)::int) ELSE 0 END AS deposit,
      coalesce(t.quoted_total_cents,0) AS goods, t.deposit_paid_at AS first_paid, t.invoice_paid_at AS paid
      FROM team_orders t WHERE lower(trim(contact_email))=${email}
  ), receipts AS (
    SELECT id, 'Deposit' AS label, deposit AS cents, first_paid AS at FROM jobs
      WHERE first_paid IS NOT NULL AND (paid IS NULL OR abs(extract(epoch FROM paid-first_paid))>=60)
    UNION ALL SELECT id, CASE WHEN first_paid IS NULL OR abs(extract(epoch FROM paid-first_paid))<60 THEN 'Full payment' ELSE 'Balance' END,
      goods + coalesce(freight,0) - CASE WHEN abs(extract(epoch FROM paid-first_paid))>=60 THEN deposit ELSE 0 END, paid
      FROM jobs WHERE paid IS NOT NULL
    UNION ALL SELECT a.team_order_id, 'Add-on', a.total_cents, a.paid_at FROM team_order_addons a
      JOIN jobs j ON j.id=a.team_order_id WHERE a.status='paid'
  ), items AS (
    SELECT j.kind,j.id,j.reference,j.label,j.status,j.at,j.production,j.reminders,j."lastReminder",
      coalesce((SELECT sum(cents) FROM receipts WHERE id=j.id),0)::int AS revenue,
      (SELECT json_agg(json_build_object('label',label,'cents',cents,'at',at) ORDER BY at) FROM receipts WHERE id=j.id) AS payments
      FROM jobs j
    UNION ALL SELECT 'shop',id,reference,replace(type::text,'_',' '),status::text,created_at,designer_cost_cents,0,NULL,
      CASE WHEN status IN ('paid','fulfilled') THEN subtotal_cents + shipping_cents - coalesce(fundraise_cents,0) ELSE 0 END,NULL
      FROM orders WHERE lower(trim(customer_email))=${email}
    UNION ALL SELECT 'invoice',id,reference,'Custom invoice',status,coalesce(paid_at,created_at),NULL,0,NULL,
      CASE WHEN status='paid' THEN total_cents-tax_cents ELSE 0 END,NULL
      FROM custom_invoices WHERE lower(trim(customer_email))=${email}
    UNION ALL SELECT 'design',id,reference,team_name,status::text,coalesce(design_fee_paid_at,created_at),NULL,follow_ups_sent,last_follow_up_at,
      CASE WHEN design_fee_payment_id IS NOT NULL THEN design_fee_amount_cents ELSE 0 END,NULL
      FROM design_requests WHERE lower(trim(contact_email))=${email}
  ) SELECT i.kind,i.id,i.reference,i.label,i.status,i.at,i.revenue,
      coalesce(c.production,i.production) AS production, c.shipping,c.other,c.revision,
      i.reminders, i."lastReminder", coalesce(i.payments,'[]'::json) AS payments
    FROM items i LEFT JOIN crm_costs c ON c.kind=i.kind AND c.record_id=i.id ORDER BY i.at DESC`;
}

export function conversations(email:string) {
  return sql`WITH phones AS (
    SELECT phone FROM customers WHERE lower(trim(email))=${email}
    UNION SELECT contact_phone FROM team_orders WHERE lower(trim(contact_email))=${email}
    UNION SELECT contact_phone FROM design_requests WHERE lower(trim(contact_email))=${email}
    UNION SELECT customer_phone FROM orders WHERE lower(trim(customer_email))=${email}
    UNION SELECT detail->>'previousPhone' FROM crm_activity WHERE email=${email}
  ), numbers AS (SELECT regexp_replace(phone,'[^0-9]','','g') AS digits FROM phones)
  SELECT created_at AS at,phone,channel,CASE WHEN direction='in' THEN 'Customer' ELSE coalesce(staff,'Slugger') END AS author,
    coalesce(nullif(body,''),'Attachment') AS body,NULL::uuid AS id FROM sms_messages
    WHERE phone IN (SELECT CASE WHEN length(digits)=10 THEN '+1' ELSE '+' END || digits FROM numbers WHERE length(digits) BETWEEN 10 AND 15)
  UNION ALL SELECT (m->>'at')::timestamptz, NULL, reference, coalesce(m->>'name',m->>'from'),coalesce(m->>'text','Attachment'),id
    FROM design_requests CROSS JOIN LATERAL jsonb_array_elements(messages) m
    WHERE lower(trim(contact_email))=${email} ORDER BY at DESC NULLS LAST`;
}

export function activity(email:string) {
  return sql`SELECT actor, action, created_at AS at,
    concat_ws(' · ',detail->>'fields',detail->>'order',detail->>'previousEmail',detail->>'note') AS summary
    FROM crm_activity WHERE email=${email} ORDER BY created_at DESC`;
}

export function saveCost(p: Extract<Command,{action:"cost"}>, actor:string) {
  return sql`WITH ${snapshot(p.email,true)}, job AS (
    SELECT id FROM records WHERE kind=${p.kind} AND id=${p.id}::uuid
  ), saved AS (
    INSERT INTO crm_costs(kind,record_id,production,shipping,other)
      SELECT ${p.kind},id,${p.production},${p.shipping},${p.other} FROM job
      ON CONFLICT(kind,record_id) DO UPDATE SET production=excluded.production,
        shipping=excluded.shipping,other=excluded.other,revision=gen_random_uuid()
      WHERE crm_costs.revision=${p.revision}::uuid RETURNING record_id
  ) INSERT INTO crm_activity(email,actor,action,detail)
    SELECT ${p.email},${actor},'Costs updated',jsonb_build_object('note',${p.kind+" · Production $"+(p.production/100).toFixed(2)+" · Shipping $"+(p.shipping/100).toFixed(2)+" · Other $"+(p.other/100).toFixed(2)}::text,'record',record_id)
    FROM saved RETURNING id`;
}

export function setPaused(email:string, stop:boolean, actor:string) {
  return sql`WITH ${snapshot(email,true)}
    INSERT INTO crm_activity(email,actor,action) SELECT ${email},${actor},${stop?"Reminders paused":"Reminders resumed"}
    WHERE EXISTS(SELECT 1 FROM records) RETURNING id`;
}

// Keep the destination login only. Never redirect a retired address or transfer
// its password, SMS consent, or existing portal session to the surviving account.
export function mergeCustomers(p: Extract<Command,{action:"merge"}>,actor:string) {
  if (p.email===p.source) throw new Error("Choose two different customers.");
  const side = (email:string) => sql`WITH ${snapshot(email,true)}
    SELECT version, (SELECT count(*) FROM profiles) AS num,
      (SELECT id FROM profiles LIMIT 1) AS cid,
      (SELECT name FROM records WHERE name<>'' ORDER BY (kind='profile') DESC,created_at DESC LIMIT 1) AS name,
      (SELECT phone FROM records WHERE phone<>'' ORDER BY (kind='profile') DESC,created_at DESC LIMIT 1) AS phone
      FROM revision`;
  return sql`WITH src AS MATERIALIZED (${side(p.source)}), dst AS MATERIALIZED (${side(p.email)}),
    allowed AS MATERIALIZED (
      SELECT a.id AS old_id,b.id AS keep_id,coalesce(dst.name,src.name) AS name,coalesce(dst.phone,src.phone) AS phone,
        a.referral_code AS old_code,coalesce(b.referral_code,a.referral_code,${randomBytes(6).toString("hex").toUpperCase()}) AS keep_code,
        a.referred_by_code AS referred, a.referral_rewarded_at AS rewarded,coalesce(a.referral_credit_cents,0) AS credit,
        src.phone AS former_phone,src.name AS former_name
      FROM src CROSS JOIN dst LEFT JOIN customers a ON a.id=src.cid LEFT JOIN customers b ON b.id=dst.cid
      WHERE src.version=${p.sourceVersion} AND dst.version=${p.version} AND src.num<=1 AND dst.num<=1
        AND (a.referred_by_code IS NULL OR b.referred_by_code IS NULL OR a.referred_by_code=b.referred_by_code)
        AND (a.referred_by_code IS NULL OR b.referral_code IS NULL OR a.referred_by_code<>b.referral_code)
        AND (b.referred_by_code IS NULL OR a.referral_code IS NULL OR b.referred_by_code<>a.referral_code)
    ), retired AS (
      DELETE FROM customers c USING allowed x WHERE c.id=x.old_id AND x.keep_id IS NOT NULL RETURNING c.id
    ), kept AS (
      UPDATE customers c SET email=${p.email}, name=x.name,phone=x.phone,updated_at=now(),
        password_hash=CASE WHEN x.keep_id IS NULL THEN NULL ELSE password_hash END,
        referral_credit_cents=referral_credit_cents+CASE WHEN x.keep_id IS NULL THEN 0 ELSE x.credit END,
        referred_by_code=coalesce(c.referred_by_code,x.referred),referral_rewarded_at=coalesce(c.referral_rewarded_at,x.rewarded)
        FROM allowed x WHERE c.id=coalesce(x.keep_id,x.old_id)
    ), created AS (
      INSERT INTO customers(email,name,phone,referral_code)
        SELECT ${p.email},name,phone,keep_code FROM allowed WHERE old_id IS NULL AND keep_id IS NULL
    ), refs AS (
      UPDATE customers c SET referred_by_code=x.keep_code FROM allowed x
        WHERE c.referred_by_code=x.old_code AND x.old_code<>x.keep_code
    ), team AS (UPDATE team_orders SET contact_email=${p.email} FROM allowed WHERE lower(trim(contact_email))=${p.source}),
    design AS (UPDATE design_requests SET contact_email=${p.email} FROM allowed WHERE lower(trim(contact_email))=${p.source}),
    shop AS (UPDATE orders SET customer_email=${p.email} FROM allowed WHERE lower(trim(customer_email))=${p.source}),
    invoice AS (UPDATE custom_invoices SET customer_email=${p.email} FROM allowed WHERE lower(trim(customer_email))=${p.source}),
    moved AS (UPDATE crm_activity SET email=${p.email} FROM allowed WHERE email=${p.source}),
    hold AS (INSERT INTO crm_activity(email,actor,action) SELECT ${p.email},${actor},'Reminders paused' FROM allowed
      WHERE ${paused(p.email)} OR ${paused(p.source)})
    INSERT INTO crm_activity(email,actor,action,detail)
      SELECT ${p.email},${actor},'Customer merged',jsonb_build_object('previousEmail',${p.source}::text,
        'previousPhone',former_phone,'previousName',former_name,'formerCode',old_code,'retiredId',old_id,
        'transferredCredit',credit) FROM allowed RETURNING id`;
}

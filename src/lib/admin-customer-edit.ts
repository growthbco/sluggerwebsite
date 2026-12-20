import { randomBytes } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

const clean = (n: number) => z.string().trim().max(n).regex(/^[^\p{Cc}]*$/u);
const key = clean(320).min(1).toLowerCase();
const shipping = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["team", "shop"]),
  line1: clean(120).min(1),
  line2: clean(120),
  city: clean(80).min(1),
  state: clean(2).toUpperCase().regex(/^[A-Z]{2}$/),
  postalCode: clean(10).regex(/^\d{5}(-\d{4})?$/),
});
export const lookup = z.strictObject({ original: key });
export const changes = lookup.extend({
  version: z.string().min(1).max(100000),
  name: clean(120).min(1).optional(),
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()).optional(),
  confirmEmail: z.boolean().optional(),
  phone: clean(40).refine(p => !p || (/^\+?[\d ().-]+$/.test(p) && /^\d{7,15}$/.test(p.replace(/\D/g, "")))).optional(),
  shipping: shipping.optional(),
}).refine(p => p.name || p.phone !== undefined || p.shipping || (p.email && p.email !== p.original));
type Changes = z.infer<typeof changes>;

export type CustomerSnapshot = {
  version: string;
  name: string;
  phone: string;
  counts: { team: number; design: number; shop: number; invoice: number };
  destinations: Array<z.infer<typeof shipping> & { reference: string }>;
};

// Use one statement for Neon HTTP. On save the same snapshot is taken under
// row locks. xmin covers changes from checkout, fulfillment and other editors.
export function snapshot(email: string, lock: boolean) {
  const where = (column: SQL) => sql`WHERE lower(btrim(${column})) = ${email}
    ORDER BY id ${lock ? sql`FOR UPDATE` : sql``}`;
  const safe = sql`archived_at IS NULL AND shipped_at IS NULL AND delivered_at IS NULL
    AND label_url IS NULL AND tracking_number IS NULL AND ship_transaction_id IS NULL
    AND coalesce(additional_shipments, '[]'::jsonb) = '[]'::jsonb
    AND coalesce(nullif(upper(shipping_address->>'country'), ''), 'US') = 'US'`;
  return sql`
    profiles AS MATERIALIZED (
      SELECT id, xmin::text AS rev, name, phone, created_at FROM customers ${where(sql`email`)}
    ), teams AS MATERIALIZED (
      SELECT id, xmin::text AS rev, contact_name AS name, contact_phone AS phone, created_at,
        reference, shipping_address, (${safe} AND NOT local_pickup AND status NOT IN ('shipped','cancelled')) AS editable
      FROM team_orders ${where(sql`contact_email`)}
    ), designs AS MATERIALIZED (
      SELECT id, xmin::text AS rev, contact_name AS name, contact_phone AS phone, created_at
      FROM design_requests ${where(sql`contact_email`)}
    ), shops AS MATERIALIZED (
      SELECT id, xmin::text AS rev, customer_name AS name, customer_phone AS phone, created_at,
        reference, shipping_address, (${safe} AND status = 'paid' AND shipping_address->>'line1' <> '') AS editable
      FROM orders ${where(sql`customer_email`)}
    ), bills AS MATERIALIZED (
      SELECT id, xmin::text AS rev, customer_name AS name, created_at
      FROM custom_invoices ${where(sql`customer_email`)}
    ), records AS (
      SELECT 'profile' AS kind, id, rev, name, phone, created_at FROM profiles
      UNION ALL SELECT 'team', id, rev, name, phone, created_at FROM teams
      UNION ALL SELECT 'design', id, rev, name, phone, created_at FROM designs
      UNION ALL SELECT 'shop', id, rev, name, phone, created_at FROM shops
      UNION ALL SELECT 'invoice', id, rev, name, NULL, created_at FROM bills
    ), revision AS (
      SELECT string_agg(kind || id::text || '/' || rev, ',' ORDER BY kind, id) AS version FROM records
    ), destinations AS (
      SELECT 'team' AS kind, id, reference, shipping_address AS addr, created_at FROM teams WHERE editable
      UNION ALL SELECT 'shop', id, reference, shipping_address, created_at FROM shops WHERE editable
    )`;
}

export function readCustomer(email: string) {
  return sql`WITH ${snapshot(email, false)}
    SELECT version,
      coalesce((SELECT name FROM records WHERE nullif(btrim(name),'') IS NOT NULL
        ORDER BY (kind='profile') DESC, created_at DESC, id LIMIT 1),'') AS name,
      coalesce((SELECT phone FROM records WHERE nullif(btrim(phone),'') IS NOT NULL
        ORDER BY (kind='profile') DESC, created_at DESC, id LIMIT 1),'') AS phone,
      json_build_object('team', (SELECT count(*) FROM teams), 'design', (SELECT count(*) FROM designs),
        'shop', (SELECT count(*) FROM shops), 'invoice', (SELECT count(*) FROM bills)) AS counts,
      coalesce((SELECT json_agg(json_build_object(
        'id', id, 'kind', kind, 'reference', reference, 'line1', coalesce(addr->>'line1',''),
        'line2', coalesce(addr->>'line2',''), 'city', coalesce(addr->>'city',''),
        'state', coalesce(addr->>'state',''), 'postalCode', coalesce(addr->>'postalCode','')
      ) ORDER BY created_at DESC) FROM destinations), '[]'::json) AS destinations
    FROM revision WHERE version IS NOT NULL AND (SELECT count(*) FROM profiles) <= 1`;
}

export function saveCustomer(p: Changes, owner: boolean, actor = "Customer") {
  const email = p.email ?? p.original;
  const moving = email !== p.original;
  if (moving && (!owner || !p.confirmEmail)) return null;
  const contact = moving || !!p.name || p.phone !== undefined;
  const phone = p.phone || null;
  const ship = p.shipping;
  const address = ship ? JSON.stringify({ line1: ship.line1, line2: ship.line2, city: ship.city,
    state: ship.state, postalCode: ship.postalCode, country: "US" }) : null;
  const taken = moving ? sql`EXISTS (
    SELECT 1 FROM customers WHERE lower(btrim(email)) = ${email}
    UNION ALL SELECT 1 FROM team_orders WHERE lower(btrim(contact_email)) = ${email}
    UNION ALL SELECT 1 FROM design_requests WHERE lower(btrim(contact_email)) = ${email}
    UNION ALL SELECT 1 FROM custom_invoices WHERE lower(btrim(customer_email)) = ${email}
    UNION ALL SELECT 1 FROM orders WHERE lower(btrim(customer_email)) = ${email}
  )` : sql`false`;
  const orderPatch = (kind: "team" | "shop") => {
    const match = sql`o.id = ${ship?.kind === kind ? ship.id : null}::uuid`;
    // A corrected destination is no longer the original Stripe confirmation.
    return sql`shipping_address = CASE WHEN ${match} THEN
        (coalesce(o.shipping_address,'{}'::jsonb) - 'confirmationSource' - 'checkoutSessionId') || ${address}::jsonb
        ELSE o.shipping_address END
      FROM allowed WHERE (${contact} OR ${match}) AND o.id IN
        (SELECT id FROM ${kind === "team" ? sql`teams` : sql`shops`})`;
  };
  const coach = sql`contact_email = CASE WHEN ${moving} THEN ${email} ELSE o.contact_email END,
    contact_name = coalesce(${p.name ?? null}, o.contact_name),
    contact_phone = CASE WHEN ${p.phone !== undefined} THEN ${phone} ELSE o.contact_phone END,
    sms_opt_in_at = CASE WHEN ${p.phone !== undefined} AND
      regexp_replace(coalesce(o.contact_phone,''),'[^0-9]','','g') <> ${(phone ?? "").replace(/\D/g,"")}
      THEN NULL ELSE o.sms_opt_in_at END`;
  const buyer = sql`customer_email = CASE WHEN ${moving} THEN ${email} ELSE o.customer_email END,
    customer_name = coalesce(${p.name ?? null}, o.customer_name)`;
  return sql`WITH ${snapshot(p.original, true)},
    decision AS (
      SELECT CASE
        WHEN version IS DISTINCT FROM ${p.version} OR (SELECT count(*) FROM profiles) > 1 THEN 'stale'
        WHEN ${taken} THEN 'duplicate'
        WHEN ${!!ship} AND NOT EXISTS (SELECT 1 FROM destinations WHERE id = ${ship?.id ?? null}::uuid
          AND kind = ${ship?.kind ?? null}) THEN 'locked'
        ELSE 'ok' END AS result FROM revision
    ), allowed AS (SELECT result FROM decision WHERE result = 'ok'),
    changed_profile AS (
      UPDATE customers c SET email = ${email}, name = coalesce(${p.name ?? null}, c.name),
        phone = CASE WHEN ${p.phone !== undefined} THEN ${phone} ELSE c.phone END,
        password_hash = CASE WHEN ${moving} THEN NULL ELSE c.password_hash END, updated_at = now()
      FROM allowed WHERE ${contact} AND c.id IN (SELECT id FROM profiles)
    ), new_profile AS (
      INSERT INTO customers(email, name, phone, referral_code)
      SELECT ${email}::text, ${p.name ?? null}::text, ${phone}::text, ${randomBytes(6).toString("hex").toUpperCase()}::text
      FROM allowed WHERE ${contact} AND NOT EXISTS (SELECT 1 FROM profiles)
    ), changed_teams AS (
      UPDATE team_orders o SET ${coach}, ${orderPatch("team")}
    ), changed_shops AS (
      UPDATE orders o SET ${buyer}, customer_phone = CASE WHEN ${p.phone !== undefined} THEN ${phone} ELSE o.customer_phone END,
        ${orderPatch("shop")}
    ), changed_designs AS (
      UPDATE design_requests o SET ${coach} FROM allowed
      WHERE ${contact} AND o.id IN (SELECT id FROM designs)
    ), changed_bills AS (
      UPDATE custom_invoices o SET ${buyer} FROM allowed
      WHERE ${moving || !!p.name} AND o.id IN (SELECT id FROM bills)
    ), moved_activity AS (
      UPDATE crm_activity SET email = ${email} FROM allowed
      WHERE ${moving} AND email = ${p.original}
    ), logged AS (
      INSERT INTO crm_activity(email, actor, action, detail)
      SELECT ${email}, ${actor}, 'Contact updated',
        jsonb_build_object('fields',${["email","name","phone","shipping"].filter(k=>k in p).join(", ")}::text,
          'previousEmail',${moving ? p.original : null}::text,
          'order', (SELECT reference FROM destinations WHERE id=${ship?.id ?? null}::uuid),
          'previousPhone', (SELECT phone FROM records WHERE phone IS NOT NULL ORDER BY (kind='profile') DESC,created_at DESC LIMIT 1))
      FROM allowed
    ) SELECT result FROM decision`;
}

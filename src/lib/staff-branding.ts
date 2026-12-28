import { sql } from "drizzle-orm";
import { getDb } from "@/db";

// A staff override on either admin page must update both halves of the same
// open job. Keep existing payment links and customer-confirmed totals intact.
export async function saveStaffBranding(
  design: { id: string; whiteLabel: boolean } | null,
  order: { id: string; whiteLabel: boolean } | null,
  remove: boolean,
) {
  if (!design && !order) return false;
  const designId = design?.id ?? null;
  const orderId = order?.id ?? null;
  const result = await getDb().execute(sql`
    with eligible_order as (
      select id from team_orders where id = ${orderId}::uuid
        and design_request_id is not distinct from ${designId}::uuid
        and white_label = ${order?.whiteLabel ?? false}
        and status in ('draft','collecting','submitted')
        and archived_at is null and quoted_total_cents is null
        and deposit_paid_at is null and invoice_paid_at is null
        and invoice_url is null and full_invoice_url is null and balance_invoice_url is null
        and spec_confirmed_at is null
      for update
    ), saved_design as (
      update design_requests set white_label = ${remove}, updated_at = now()
      where id = ${designId}::uuid and white_label = ${design?.whiteLabel ?? false}
        and (${orderId}::uuid is null or exists (select 1 from eligible_order))
        and not exists (select 1 from team_orders where design_request_id = ${designId}::uuid
          and archived_at is null and status <> 'cancelled' and id is distinct from ${orderId}::uuid)
      returning id
    ), saved_order as (
      update team_orders set white_label = ${remove}, updated_at = now()
      where id in (select id from eligible_order)
        and (${designId}::uuid is null or exists (select 1 from saved_design))
      returning id
    )
    select id from saved_design union all select id from saved_order
  `);
  return result.rows.length === Number(!!order) + Number(!!design);
}

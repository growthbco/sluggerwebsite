import { sql } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { crmActivity, teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { editableStages } from "@/lib/team-order-stage";

export const runtime = "nodejs";

const stage = z.enum(editableStages);
const change = z.strictObject({ teamOrderId: z.uuid(), from: stage, to: stage })
  .refine(({ from, to }) => from !== to);
const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return fail(gate.status, "Staff access required.");
  if (!dbEnabled()) return fail(503, "Database unavailable.");
  const input = change.safeParse(await request.json().catch(() => null));
  if (!input.success) return fail(400, "Choose a different order status.");

  const { teamOrderId, from, to } = input.data;
  try {
    // Compare and change the current stage in the same statement as the audit
    // entry. A stale tab cannot reopen a shipment or create a payment record.
    const result = await getDb().execute(sql`
      WITH moved AS (
        UPDATE ${teamOrders}
        SET status = ${to}::team_order_status, updated_at = now()
        WHERE id = ${teamOrderId}::uuid AND status = ${from}::team_order_status
          AND invoice_paid_at IS NOT NULL AND archived_at IS NULL
          AND shipped_at IS NULL AND delivered_at IS NULL
        RETURNING id, contact_email
      )
      INSERT INTO ${crmActivity} (email, actor, action, detail)
      SELECT contact_email, ${gate.session.name}, 'Order status changed',
        jsonb_build_object('teamOrderId', id, 'from', ${from}::text, 'to', ${to}::text)
      FROM moved
      RETURNING id
    `);
    if (!result.rows.length) return fail(409, "This order changed or is no longer eligible. Refresh the order and check its status.");
    return Response.json({ status: to });
  } catch {
    return fail(500, "Couldn’t confirm the status change. Refresh the order before trying again.");
  }
}

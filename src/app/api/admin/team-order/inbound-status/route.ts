import { eq } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { getLiveTracking } from "@/lib/shippo";

// Carrier scans are optional. Never hold the order list open for them, or
// accept an arbitrary tracking number instead of the one on this record.
export async function GET(request: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return new Response(null, { status: gate.status });
  if (!dbEnabled()) return new Response(null, { status: 503 });
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return new Response(null, { status: 400 });
  const [shipment] = await getDb().select({
    carrier: teamOrders.inboundCarrier, number: teamOrders.inboundTrackingNumber,
  }).from(teamOrders).where(eq(teamOrders.id, id.data)).limit(1);
  if (!shipment?.number) return new Response(null, { status: 404 });
  const scan = await getLiveTracking(shipment.carrier, shipment.number);
  return Response.json({ ...shipment, scan }, { headers: { "Cache-Control": "private, no-store" } });
}

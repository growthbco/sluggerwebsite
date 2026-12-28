import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { designRequests, smsContacts, smsMessages, teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { sendSms, toE164 } from "@/lib/sms";
import { hasOrderTextPermission, orderReplyThreads } from "@/lib/team-order-replies";
import { needsTextReview } from "@/lib/customer-text-review";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) {
    return NextResponse.json(
      { error: gate.status === 403 ? "Forbidden" : "Unauthorized" },
      { status: gate.status },
    );
  }
  if (needsTextReview(gate.session)) {
    return NextResponse.json({ error: "Open Texts to review this message before sending." }, { status: 409 });
  }
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });

  let body: { teamOrderId?: string; message?: string; arrivalInvoice?: string; replyToId?: string; requestedReply?: boolean } = {};
  try { body = await req.json(); } catch {}
  const teamOrderId = body.teamOrderId?.trim();
  const message = body.message?.trim().slice(0, 1500) ?? "";
  if (!teamOrderId) return NextResponse.json({ error: "Team order required." }, { status: 400 });
  if (!message) return NextResponse.json({ error: "Type a message first." }, { status: 400 });

  const db = getDb();
  const [order] = await db
    .select({
      balanceInvoiceUrl: teamOrders.balanceInvoiceUrl,
      depositPaidAt: teamOrders.depositPaidAt,
      invoicePaidAt: teamOrders.invoicePaidAt,
      shippedAt: teamOrders.shippedAt,
      trackingNumber: teamOrders.trackingNumber,
      localPickup: teamOrders.localPickup,
      rushShipping: teamOrders.rushShipping,
      contactName: teamOrders.contactName,
      contactPhone: teamOrders.contactPhone,
      smsOptInAt: teamOrders.smsOptInAt,
      designPhone: designRequests.contactPhone,
      designOptIn: designRequests.smsOptInAt,
    })
    .from(teamOrders)
    .leftJoin(designRequests, eq(teamOrders.designRequestId, designRequests.id))
    .where(eq(teamOrders.id, teamOrderId))
    .limit(1);

  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if (body.arrivalInvoice !== undefined) {
    if (!order.depositPaidAt || order.invoicePaidAt || order.localPickup || order.rushShipping ||
        order.shippedAt || order.trackingNumber || !order.balanceInvoiceUrl ||
        body.arrivalInvoice !== order.balanceInvoiceUrl || !message.split(/\s+/).includes(order.balanceInvoiceUrl)) {
      return NextResponse.json({ error: "Check the order and current final invoice link. Refresh before texting." }, { status: 409 });
    }
  }

  const phone = toE164(order.contactPhone);
  if (!phone) {
    return NextResponse.json({ error: "This order does not have a valid customer phone number." }, { status: 400 });
  }

  const thread = (await orderReplyThreads([phone])).get(phone);
  if (thread?.blocked) return NextResponse.json({error:"Customer opted out of texts."},{status:409});
  if (!hasOrderTextPermission(order) || body.replyToId !== undefined) {
    if (!thread?.reply || thread.reply.id !== body.replyToId || body.requestedReply !== true) {
      return NextResponse.json({error:"Review the latest incoming SMS and confirm this is a direct reply. Refresh Team Orders."},{status:409});
    }
    if (body.arrivalInvoice === undefined && /buy[.]stripe[.]com/i.test(message)) {
      return NextResponse.json({error:"Use Reply with invoice to include the current Stripe link."},{status:409});
    }
  }

  const result = await sendSms(phone, message);
  if (!result.ok) {
    return NextResponse.json(
      { error: "The text provider rejected the message. Check the number and try again." },
      { status: 502 },
    );
  }

  await Promise.all([
    db
      .insert(smsContacts)
      .values({ phone, name: order.contactName })
      .onConflictDoUpdate({ target: smsContacts.phone, set: { name: order.contactName } }),
    db.insert(smsMessages).values({
      phone,
      direction: "out",
      channel: "sms",
      body: message,
      staff: gate.session.name,
      twilioSid: result.sid ?? null,
    }),
  ]);

  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { crmActivity, teamOrders } from "@/db/schema";
import { getRoster, invoiceRosterEntries } from "@/lib/team-orders";
import { computeTeamOrderQuote, estimateOrderParcelsOz } from "@/lib/team-order-pricing";
import { teamInvoiceDestination } from "@/lib/team-invoice-destination";
import { taxCents } from "@/lib/pricing";
import { renderTeamOrderInvoice } from "@/lib/email";
import { requireApiRole } from "@/lib/admin-auth";

export const runtime = "nodejs";

// Admin-only: render a copy of the invoice email the customer received (or,
// before anything is sent, a preview of what the starting invoice will say).
// Numbers are rebuilt with the same logic as the send route; the pay links
// are the stored Stripe links, so this page mirrors the customer's email.
export async function GET(req: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const db = getDb();
  const [order] = await db.select().from(teamOrders).where(eq(teamOrders.id, id)).limit(1);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Latest stage by default: balance after a deposit, otherwise the starting
  // invoice (50% for Standard, pay-in-full for Rush).
  const stageParam = url.searchParams.get("stage");
  const stage: "deposit" | "balance" =
    stageParam === "deposit" || stageParam === "balance"
      ? stageParam
      : order.balanceInvoiceUrl || order.depositPaidAt
        ? "balance"
        : "deposit";

  const roster = await getRoster(order.id);
  const quote = roster.length ? computeTeamOrderQuote(order, roster) : null;
  // Hats ship in their own box, so a mixed order is 2 parcels - note it on the
  // shipping line so a bigger shipping charge is self-explanatory.
  const parcels = estimateOrderParcelsOz(roster);
  const shipBoxes = [parcels.apparelOz, parcels.hatOz].filter((w) => w > 0).length;

  const totalCents = order.quotedTotalCents ?? quote?.totalCents ?? 0;
  if (totalCents <= 0) {
    return new Response("<p style='font-family:sans-serif;padding:2rem;'>No roster / nothing to invoice yet for this order.</p>", {
      headers: { "Content-Type": "text/html" },
    });
  }
  const depositCents = order.depositCents ?? Math.round(totalCents / 2);
  const rushRequiresFullPayment = stage === "deposit" && order.rushShipping;
  const invoiceStage = rushRequiresFullPayment ? "full" : stage;
  const dueCents = rushRequiresFullPayment ? totalCents : stage === "deposit" ? depositCents : totalCents - depositCents;

  // Preserve the actual tax on a deposit collected before the address
  // became available. Legacy receipts retain their previous calculation.
  const history = await db.select({ detail: crmActivity.detail }).from(crmActivity)
    .where(and(eq(crmActivity.email, order.contactEmail.trim().toLowerCase()),
      inArray(crmActivity.action, ["Invoice email accepted", "Invoice email unconfirmed"]),
      eq(sql`${crmActivity.detail}->>'teamOrderId'`, order.id)))
    .orderBy(desc(crmActivity.createdAt));
  const snapshots = history.map(r => r.detail as { stage: string; amounts?: {
    tax: number; credit: number; fullTax: number; fullCredit: number;
  } });
  const starting = snapshots.find(r => r.stage === "deposit" || r.stage === "full")?.amounts;
  const final = snapshots.find(r => r.stage === "balance")?.amounts;
  const amounts = stage === "balance" ? final : starting;
  const legacyTax = (goods: number) => order.taxExempt ? 0 : taxCents(goods);

  // If the order is fully paid, show a RECEIPT (verify payment without Stripe)
  // instead of an invoice with pay buttons.
  if (order.invoicePaidAt) {
    const money = (c: number) => `$${(c / 100).toFixed(2)}`;
    const paidInFull = Boolean(order.depositPaidAt && Math.abs(+order.invoicePaidAt - +order.depositPaidAt) < 60000 && !order.balanceInvoiceUrl);
    const tax = paidInFull ? starting?.fullTax ?? legacyTax(totalCents)
      : !starting && !final ? legacyTax(totalCents)
      : (starting?.tax ?? legacyTax(depositCents)) + (final?.tax ?? legacyTax(totalCents - depositCents));
    const credit = paidInFull ? starting?.fullCredit ?? 0 : final?.credit ?? 0;
    const ship = order.shippingChargedCents ?? 0;
    const grand = totalCents + tax + ship - credit;
    const paidDate = order.invoicePaidAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
    const itemRows = (quote?.lines ?? [])
      .map((l) => `<tr><td style="padding:6px 14px;">${l.label}${l.quantity > 1 ? ` &times; ${l.quantity}` : ""}</td><td style="padding:6px 14px;text-align:right;">${money(l.totalCents)}</td></tr>`)
      .join("");
    const line = (label: string, val: string, strong = false) =>
      `<tr><td style="padding:6px 14px;border-top:1px solid #eee;${strong ? "font-weight:bold;" : ""}">${label}</td><td style="padding:6px 14px;text-align:right;border-top:1px solid #eee;${strong ? "font-weight:bold;" : ""}">${val}</td></tr>`;
    const receipt = `
      <div style="max-width:640px;margin:24px auto;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;border:1px solid #e5e5e5;">
        <div style="background:#13160b;color:#e8e2d0;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;">
          <div><div style="font-weight:bold;font-size:18px;">Slugger Athletics</div><div style="font-size:12px;opacity:.8;">Receipt · ${order.reference}</div></div>
          <span style="background:#1f8a4c;color:#fff;font-weight:bold;padding:6px 12px;border-radius:4px;font-size:13px;">PAID</span>
        </div>
        <div style="padding:16px 20px;font-size:14px;">
          <p style="margin:0 0 4px;"><strong>${order.teamName}</strong></p>
          <p style="margin:0;color:#666;font-size:13px;">${paidInFull ? "Paid in full" : "Deposit + balance paid"} on ${paidDate}</p>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          ${itemRows}
          ${line("Subtotal", money(totalCents))}
          ${credit ? line("Referral credit", money(-credit)) : ""}
          ${line("Sales tax", order.taxExempt && !tax ? "Exempt" : money(tax))}
          ${line(`Shipping${shipBoxes > 1 ? ` (${shipBoxes} boxes - hats ship separately)` : ""}`, ship > 0 ? money(ship) : order.rushShipping ? "Included with Rush" : order.localPickup ? "Local pickup" : "$0.00")}
          ${line("Total paid", money(grand), true)}
        </table>
        <p style="padding:14px 20px;color:#888;font-size:12px;margin:0;">Charged via Stripe to the card on file. This receipt reflects your system's record - no Stripe login needed.</p>
      </div>`;
    const banner = `ADMIN RECEIPT - ${order.teamName} (${order.reference}) is PAID (${money(grand)} total). Emailed contact: ${order.contactEmail}.`;
    return new Response(
      `<div style="background:#123a22;color:#d6f5e2;font-family:sans-serif;font-size:13px;padding:10px 16px;text-align:center;">${banner}</div>${receipt}`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  // Mirror the send route: line items appear on the deposit invoice only.
  const lines = stage === "deposit" && quote ? [...quote.lines] : [];
  if (stage === "deposit" && quote && quote.rushFeeCents > 0) {
    lines.push({ label: "Two-Week Rush Production Fee", quantity: 1, unitPriceCents: quote.rushFeeCents, totalCents: quote.rushFeeCents });
  }
  if (stage === "deposit" && quote && quote.priorityFeeCents > 0) {
    lines.push({ label: "One-Week Priority Production Premium", quantity: 1, unitPriceCents: quote.priorityFeeCents, totalCents: quote.priorityFeeCents });
  }

  const sentUrl = stage === "deposit" ? order.invoiceUrl : order.balanceInvoiceUrl;
  const { subject, html } = renderTeamOrderInvoice({
    teamName: order.teamName,
    reference: order.reference,
    stage: invoiceStage,
    lines,
    totalCents,
    dueCents,
    taxDueCents: amounts?.tax ?? (!sentUrl && teamInvoiceDestination(order).location === "outside" ? 0 : legacyTax(dueCents)),
    creditAppliedCents: amounts?.credit,
    taxExempt: order.taxExempt,
    shipCents: stage === "balance" ? order.shippingChargedCents ?? 0 : 0,
    shipBoxes,
    roster: invoiceRosterEntries(roster),
    payUrl: sentUrl ?? "#",
    payFullUrl: stage === "deposit" && !rushRequiresFullPayment ? order.fullInvoiceUrl ?? undefined : undefined,
    localPickup: order.localPickup,
    shippingIncludedWithRush: order.rushShipping,
  });

  const banner = sentUrl
    ? `ADMIN VIEW - copy of the ${invoiceStage} invoice emailed to ${order.contactEmail}. Subject: "${subject}"`
    : `ADMIN PREVIEW - this ${invoiceStage} invoice has NOT been sent yet; this is what the customer will receive. Numbers reflect the current roster.`;

  return new Response(
    `<div style="background:#1a1a14;color:#e8e2d0;font-family:sans-serif;font-size:13px;padding:10px 16px;text-align:center;">${banner}</div>${html}`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

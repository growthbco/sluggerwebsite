// This module stays on the server. Never put costs or exception notes into
// public quotes, customer spec snapshots, receipts, or production messages.
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { crmCosts, designRequests } from "@/db/schema";
import { designerCostCents } from "@/lib/designer-invoices";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { JERSEY_MATERIALS, itemLabel, notDesignerMade } from "@/lib/order-items";
import { itemPriceCents, type computeTeamOrderPricing, type TeamPricingOrder } from "@/lib/team-order-pricing";
import { rushFeeCentsForPieces } from "@/lib/rush-pricing";
import type { CustomerOrderSpec } from "@/lib/order-spec";

type Pricing = ReturnType<typeof computeTeamOrderPricing>;
type Order = TeamPricingOrder & {
  sport?: string | null;
  designerCostCents?: number | null;
  quotedTotalCents?: number | null;
  specSnapshot?: CustomerOrderSpec | null;
  depositCents?: number | null;
  depositPaidAt?: Date | null;
  invoicePaidAt?: Date | null;
};
type Request = { productTypes?: string[] | null; jerseyStyle?: string | null };
type Context = {
  request?: Request | null;
  production?: number | null;
  bankedCredit?: number | null;
  locked?: boolean;
};

export async function getRecordedProduction(id: string) {
  const [row] = await getDb().select({ production: crmCosts.production }).from(crmCosts)
    .where(and(eq(crmCosts.kind, "team"), eq(crmCosts.recordId, id))).limit(1);
  return row?.production ?? null;
}

export async function getRequestedProducts(id: string | null) {
  if (!id) return null;
  const [row] = await getDb().select({ productTypes: designRequests.productTypes, jerseyStyle: designRequests.jerseyStyle })
    .from(designRequests).where(eq(designRequests.id, id)).limit(1);
  return row ?? null;
}

const money = (c: number) => "$" + (c / 100).toFixed(2);
const normalized = (value?: string | null) => (value ?? "").toLowerCase().replace(/standard|jersey|[\s_-]/g, "");

// Bonans quoted $14 for the spandex top and $28 for the set. Our flag
// football page lists $28 per piece. These are comparisons, never overrides.
const flagRetail = itemPriceCents("flag_football_jersey");
const flagTopCost = 1400;
const flagSetCost = 2800;

/** The coach can apply credit only on a full payment or on the balance. */
export function teamInvoiceCredit(banked: number, due: number) {
  return Math.max(0, Math.min(banked, due - 100));
}

export function reviewTeamPricing(order: Order, pricing: Pricing, context: Context = {}) {
  const { products, quote, unmatched } = pricing;
  const warnings: string[] = [];
  const holds: string[] = [];
  // A warning is visible to staff. Only verifiable omissions and undercharges
  // stop an unattended invoice. A blank cost alone is never evidence of loss.
  const flagIssue = (message: string, pause = false) => {
    warnings.push(message);
    if (pause) holds.push(message);
  };
  const issue = garmentPriceIssue(order);
  if (issue) flagIssue(issue, true);
  const keys = new Set(products.map(p => p.key));
  const flag = keys.has("flag_football_jersey");
  const isFlagSport = /flag[ _-]*football/i.test(order.sport ?? "");
  const requested = context.request?.productTypes ?? [];
  const requestedStyle = context.request?.jerseyStyle;
  const hasJersey = keys.has("jersey");
  const material = hasJersey ? JERSEY_MATERIALS.find(m => m.key === order.jerseyMaterial)?.label ?? order.jerseyMaterial : null;
  const hasPolo = keys.has("polo") || keys.has("polo_pin_dot");
  if (requested.some(p => /\bpolo(s)?\b/i.test(p)) && !hasPolo)
    flagIssue("The design request includes a polo. No polo is priced on this roster.", hasJersey);
  const omitted = [...new Set(order.items ?? [])].filter(key => !keys.has(key));
  if (omitted.length) flagIssue("No price or quantity for " + omitted.map(itemLabel).join(", ") + " on this order.", true);
  if (hasJersey && requestedStyle && normalized(requestedStyle) !== normalized(order.jerseyStyle)) {
    const cheaperCut = itemPriceCents("jersey", requestedStyle, false, order.jerseyMaterial) >
      itemPriceCents("jersey", order.jerseyStyle, false, order.jerseyMaterial);
    flagIssue("Requested " + requestedStyle + ". The roster uses " + (order.jerseyStyle || "an unspecified style") + ".", cheaperCut);
  }
  if (hasJersey && isFlagSport && !flag)
    warnings.push("A regular jersey is selected for flag football. Confirm the spandex top and shorts.");
  if (unmatched.length) flagIssue("Check roster sizes that do not match a priced product (" + unmatched.join(", ") + ").", true);
  const saved = order.specSnapshot;
  if (saved) {
    // A changed branding selection can leave the garment prices identical.
    // Pause unattended sends (even with a negotiated rate) if the fee changed
    // since confirmation. A paid deposit always retains its locked total.
    if (!context.locked && Array.isArray(saved.priceLines)) {
      const accepted = saved.priceLines.find(line => /^White-label\b/i.test(line.label))?.totalCents ?? 0;
      const current = pricing.brandingLine?.totalCents ?? 0;
      if (accepted !== current) flagIssue("Slugger branding removal changed from " +
        money(accepted) + " to " + money(current) + ". Confirm this with the customer before sending.", true);
    }
    if (saved.pieceCount > quote.pieces)
      flagIssue("The customer confirmed " + saved.pieceCount + " pieces. Only " + quote.pieces + " are priced.", true);
    if (normalized(saved.jerseyStyle) !== normalized(order.jerseyStyle) ||
        (hasJersey && saved.jerseyMaterial && saved.jerseyMaterial !== material && saved.jerseyMaterial !== order.jerseyMaterial))
      warnings.push("The jersey cut or fabric differs from the customer's confirmed order.");
    const savedGarments = saved.priceLines?.filter(line => !/^(Embroidery Setup Fee|White-label)/i.test(line.label));
    const lowerGoods = savedGarments && savedGarments.reduce((sum, line) => sum + line.totalCents, 0) >
      products.reduce((sum, line) => sum + line.totalCents, 0);
    if (saved.merchandiseSubtotalCents !== quote.totalCents)
      flagIssue("Customer confirmed " + money(saved.merchandiseSubtotalCents) + ". Current quote is " + money(quote.totalCents) + ".",
        !!lowerGoods && !order.customJerseyCents && !order.localPricing);
    else if (saved.priceLines && saved.priceLines.some(l => !quote.lines.some(q =>
      l.label === q.label && l.quantity === q.quantity && l.unitPriceCents === q.unitPriceCents)))
      warnings.push("Items or quantities have changed since the customer confirmed this total.");
  }
  const drift = order.quotedTotalCents != null && order.quotedTotalCents !== quote.totalCents;
  if (drift) warnings.push("Saved quote " + money(order.quotedTotalCents!) + " differs from the roster at " +
    money(quote.totalCents) + (context.locked ? ". The saved total still applies." : ". Sending will use the roster."));
  if (order.rushShipping && quote.rushFeeCents < rushFeeCentsForPieces(quote.pieces))
    warnings.push("Rush fee reduced by " + money(rushFeeCentsForPieces(quote.pieces) - quote.rushFeeCents) + ". Delivery is still included.");

  const lines = products.map(({ key, label, quantity, unitPriceCents, totalCents }) => {
    const flagTop = key === "flag_football_jersey";
    const flagShorts = key === "shorts" && (flag || isFlagSport);
    const listCents = flagShorts || flagTop ? flagRetail : itemPriceCents(key, order.jerseyStyle, false, order.jerseyMaterial);
    const unitCostCents = flagTop ? flagTopCost
      : flagShorts ? (flag ? flagSetCost - flagTopCost : null)
      : notDesignerMade(key) || (key === "jersey" && (issue || isFlagSport || /bowling|camp collar/i.test(label)))
        ? null : designerCostCents(label, order.jerseyMaterial, order.sport);
    const difference = (listCents - unitPriceCents) * quantity;
    const negotiated = key === "jersey" && !!(order.customJerseyCents || order.localPricing);
    if (difference > 0) {
      const rate = negotiated ? order.customJerseyCents ? "Negotiated rate" : "Local rate" : "Quoted rate";
      flagIssue(rate + " for " + label + " comes to " + money(difference) + " below list across " +
        quantity + (quantity === 1 ? " piece." : " pieces."), !negotiated);
    }
    if (unitCostCents !== null && unitPriceCents <= unitCostCents)
      flagIssue(label + " is at or below estimated production cost.", !negotiated && unitPriceCents < unitCostCents);
    return { key, label, quantity, totalCents, listCents, unitPriceCents, unitCostCents };
  });
  const missing = lines.filter(l => l.unitCostCents === null);
  const estimatedCostCents = !missing.length && lines.length && !unmatched.length
    ? lines.reduce((sum, l) => sum + l.quantity * l.unitCostCents!, 0) : null;
  // The CRM ledger is the existing source of record. The designer field
  // does not cover in-house or outsourced items such as hats.
  const source = context.production != null ? "CRM" : order.designerCostCents != null ? "Designer" : "Estimate";
  const costCents = context.production ?? (lines.some(l => notDesignerMade(l.key)) ? null : order.designerCostCents ?? estimatedCostCents);
  if (context.production != null && order.designerCostCents != null && order.designerCostCents !== context.production)
    warnings.push("CRM production cost differs from the recorded designer cost of " + money(order.designerCostCents) + ". Check both entries.");
  if (costCents === null && missing.length) warnings.push("Confirm production cost for " + missing.map(l => l.label).join(", ") + ".");
  const goodsCents = lines.reduce((sum, l) => sum + l.totalCents, 0);
  const basis = order.depositPaidAt && order.quotedTotalCents != null
    ? order.quotedTotalCents - (order.depositCents ?? Math.round(order.quotedTotalCents / 2))
    : quote.totalCents;
  const creditCents = order.invoicePaidAt ? 0 : teamInvoiceCredit(context.bankedCredit ?? 0, basis);
  // When the balance is locked at a different amount the old fee breakdown
  // may be unavailable. Do not imply the live roster is the invoice margin.
  const marginCents = costCents === null || unmatched.length || !lines.length || (context.locked && drift)
    ? null : goodsCents - creditCents - costCents;
  const marginPct = marginCents !== null && goodsCents > creditCents ? marginCents / (goodsCents - creditCents) * 100 : null;
  const approvedRate = lines.some(l => l.key === "jersey" && (order.localPricing || order.customJerseyCents) && l.unitPriceCents < l.listCents);
  if (costCents !== null && costCents > goodsCents && !approvedRate)
    flagIssue("Production cost exceeds garment revenue by " + money(costCents - goodsCents) + ".", true);
  else if (marginCents !== null && marginCents <= 0) warnings.push("The projected margin is zero or negative.");
  else if (marginPct !== null && marginPct < 30) warnings.push("Gross margin is below 30% before unrecorded expenses.");
  return {
    requested: requested.join(", "), material: flag ? "Stretch spandex" : material || null,
    lines, goodsCents, creditCents, estimatedCostCents, costCents, source, marginCents, marginPct,
    warnings, holds, listGapCents: lines.reduce((sum, l) => sum + Math.max(0, l.listCents - l.unitPriceCents) * l.quantity, 0),
  };
}

export type ProfitReview = ReturnType<typeof reviewTeamPricing>;

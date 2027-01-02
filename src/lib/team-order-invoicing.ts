// Team-order invoicing, shared by the admin "Send invoice" button
// and the auto-invoice that fires when a roster is submitted:
//   stage "deposit" - 50% of the roster total; production starts on payment
//                     (Rush orders instead receive one required full-payment link)
//   stage "balance" - the remaining half, sent when the order is ready
// Each is a one-time Stripe Payment Link (checkout sessions expire in 24h;
// payment links don't).

import { teamInvoiceDestination } from "@/lib/team-invoice-destination";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { recordInvoiceEmail } from "@/lib/order-history";
import { getRecordedProduction, getRequestedProducts, reviewTeamPricing, teamInvoiceCredit, type ProfitReview } from "@/lib/team-order-profit";
import { reversibleSizeIssue } from "@/lib/roster-validation";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { getDb } from "@/db";
import { crmActivity, teamOrders } from "@/db/schema";
import { getRoster, invoiceRosterEntries, ensureTeamOrderDiscordThread } from "@/lib/team-orders";
import { computeTeamOrderPricing, estimateOrderParcelsOz } from "@/lib/team-order-pricing";
import { taxCents, SALES_TAX_LABEL } from "@/lib/pricing";
import { emailTeamOrderInvoice } from "@/lib/email";
import { getStripe } from "@/lib/stripe";
import { getCustomer } from "@/lib/customers";
import { smsIfConsented } from "@/lib/sms";
import { resolveTeamOrderInvoicePickup, shouldChargeAdditionalTeamOrderShipping } from "@/lib/team-order-shipping";
import { isTeamOrderDiscordShippingConfirmed } from "@/lib/team-order-discord-shipping";
import {
  createShippingProtectionPrice,
  estimatedPostageFromChargedShipping,
  shippingProtectionCents,
} from "@/lib/shipping-protection";

export type InvoiceResult =
  | { ok: true; stage: string; totalCents: number; dueCents: number; shipCents: number; creditAppliedCents: number; taxDueCents: number; invoiceUrl: string | null; fullInvoiceUrl?: string; emailed: boolean; teamName: string; reference: string }
  | { ok: false; error: string; status: number };

/** A reissued invoice must retire every older link for that same stage. This
 * also expires already-open Checkout Sessions so a customer cannot finish an
 * outdated shipping choice in another tab. */
async function deactivateSupersededPaymentLinks(
  stripe: ReturnType<typeof getStripe>,
  urls: Array<string | null | undefined>,
): Promise<void> {
  const wanted = new Set(urls.filter((url): url is string => Boolean(url)));
  if (wanted.size === 0) return;
  for await (const paymentLink of stripe.paymentLinks.list({ active: true, limit: 100 })) {
    if (!wanted.has(paymentLink.url)) continue;
    try {
      const sessions = await stripe.checkout.sessions.list({ payment_link: paymentLink.id, status: "open", limit: 100 });
      await Promise.allSettled(sessions.data.map((session) => stripe.checkout.sessions.expire(session.id)));
      await stripe.paymentLinks.update(paymentLink.id, { active: false });
      wanted.delete(paymentLink.url);
      if (!wanted.size) break;
    } catch (error) {
      console.error("Could not deactivate superseded team-order payment link:", paymentLink.id, error);
    }
  }
}

type InvoiceOptions = {
  teamOrderId: string;
  stage: "deposit" | "balance";
  ship?: "auto" | "pickup";
  shipWeightOz?: number;
  // Only a customer changing delivery may replace an existing invoice.
  changeDelivery?: boolean;
  prepareOnly?: boolean;
};

export type InvoiceReview = {
  existingBalance?: boolean;
  revision: string;
  profit: ProfitReview;
  recipient: string;
  destination: ReturnType<typeof teamInvoiceDestination>;
  stage: "deposit" | "full" | "balance";
  dueCents: number;
  /** Full-order charge already included in the quoted subtotal. */
  brandingFeeCents?: number;
  creditCents: number;
  taxCents: number;
  taxExempt: boolean;
  shippingCents: number;
  fullPaymentCents: number | null;
  localPickup: boolean;
  rush: boolean;
};
type PreviewResult = { ok: true; review: InvoiceReview } | Extract<InvoiceResult, { ok: false }>;
type ReviewDecision = { actor: string; revision: string; reason: string };

/** Only the money-authorized staff endpoint may request private review data.
 * The preview takes the very same path as send up to the first write. */
export function previewTeamOrderInvoice(opts: InvoiceOptions): Promise<PreviewResult> {
  return processInvoice(opts, "preview");
}

export function sendTeamOrderInvoice(opts: InvoiceOptions, decision?: ReviewDecision): Promise<InvoiceResult> {
  return processInvoice(opts, "send", decision);
}

// Prepare the portal link without notifying the customer or starting reminders.
export async function prepareDepositBalance(teamOrderId: string) {
  try {
    const result = await sendTeamOrderInvoice({ teamOrderId, stage: "balance", prepareOnly: true });
    if (!result.ok && result.error !== "Balance already prepared.") console.warn("Balance preparation needs review", teamOrderId, result.status);
  } catch { console.error("Balance preparation failed", teamOrderId); }
}

function processInvoice(opts: InvoiceOptions, mode: "preview"): Promise<PreviewResult>;
function processInvoice(opts: InvoiceOptions, mode: "send", decision?: ReviewDecision): Promise<InvoiceResult>;
async function processInvoice(opts: InvoiceOptions, mode: "preview" | "send", decision?: ReviewDecision): Promise<PreviewResult | InvoiceResult> {
  const stage = opts.stage === "balance" ? "balance" : "deposit";
  const db = getDb();
  const [order] = await db.select().from(teamOrders).where(eq(teamOrders.id, opts.teamOrderId)).limit(1);
  if (!order) return { ok: false as const, error: "Team order not found", status: 404 };
  const existing = stage === "balance" && !opts.changeDelivery ? order.balanceInvoiceUrl : null;
  if (existing && opts.prepareOnly && !decision) return {ok:false,status:409,error:"Balance already prepared."};
  if (opts.prepareOnly && (stage !== "balance" || order.archivedAt || order.status === "cancelled" || order.shippedAt)) {
    return { ok: false, status: 409, error: "Refresh the order before preparing a balance." };
  }
  const garmentIssue = garmentPriceIssue(order);
  if (garmentIssue) return { ok: false as const, error: garmentIssue, status: 409 };
  const supersededUrls = stage === "deposit"
    ? [order.invoiceUrl, order.fullInvoiceUrl]
    : [order.balanceInvoiceUrl];
  if (order.invoicePaidAt) return { ok: false as const, error: "This order is already paid in full.", status: 409 };
  if (stage === "deposit" && order.depositPaidAt) {
    return { ok: false as const, error: "Deposit already paid - send the final invoice instead.", status: 409 };
  }
  if (stage === "balance" && !order.depositPaidAt) {
    return { ok: false as const, error: order.rushShipping ? "Rush orders require full payment before production starts." : "Send (and collect) the 50% deposit first.", status: 409 };
  }
  // Keep checkout wording, address collection, saved order, and the eventual
  // paid Discord notification aligned with the staff's final delivery choice.
  if (existing && (opts.shipWeightOz || (opts.ship && (opts.ship === "pickup") !== !!order.localPickup))) {
    return { ok: false, status: 409, error: "The existing invoice has different delivery terms. Review delivery before resending." };
  }
  order.localPickup = resolveTeamOrderInvoicePickup({ stage, localPickup: order.localPickup, ship: opts.ship });

  // Price from the roster; the balance stage reuses the locked-in quote so a
  // late roster edit can't silently change what was already deposited against.
  // Roster recap goes on every invoice so the coach can reference exactly
  // what they're paying for.
  const destination = teamInvoiceDestination(order);
  if (stage === "balance" && !order.localPickup && !destination.complete) {
    return { ok: false, status: 409, error: "Check the shipping street, city, state and ZIP before sending. Saved address: " + destination.address };
  }
  // A shipped balance uses its destination. Keep existing deposit behavior
  // when checkout has not collected an address yet.
  const skipTax = order.taxExempt || destination.location === "outside";
  const [roster, customer, production, request] = await Promise.all([
    getRoster(order.id), getCustomer(order.contactEmail),
    getRecordedProduction(order.id), getRequestedProducts(order.designRequestId),
  ]);

  if (stage === "deposit") {
    for (const row of roster) {
      if (row.filledBy === "addon") continue;
      const issue = reversibleSizeIssue(row, order.jerseyStyle);
      if (issue) return { ok: false, status: 409, error: issue };
    }
  }

  // One-time embroidery fee: if a SIBLING order of the same design already
  // paid an invoice that included hats, the digitizing was already covered -
  // auto-waive it here (persisted, so estimates agree afterwards).
  const hasHats = (rows: { sizes?: Record<string, string> | null }[]) =>
    rows.some((r) => Object.entries(r.sizes ?? {}).some(([k, v]) => (k === "fitted_hat" || k === "snapback_hat") && (v ?? "").trim()));
  if (!order.embroideryFeeWaived && order.designRequestId && hasHats(roster)) {
    const { ne, and, isNotNull, or } = await import("drizzle-orm");
    const sibs = await db
      .select({ id: teamOrders.id })
      .from(teamOrders)
      .where(and(
        eq(teamOrders.designRequestId, order.designRequestId),
        ne(teamOrders.id, order.id),
        or(isNotNull(teamOrders.depositPaidAt), isNotNull(teamOrders.invoicePaidAt)),
      ));
    for (const s of sibs) {
      if (hasHats(await getRoster(s.id))) {
        // Save the waiver only with a successful invoice, never during preview.
        order.embroideryFeeWaived = true;
        break;
      }
    }
  }

  const pricing = computeTeamOrderPricing(order, roster);
  let totalCents = order.quotedTotalCents ?? 0;
  let quoteLines: { label: string; quantity: number; unitPriceCents: number; totalCents: number }[] = [];
  if (stage === "deposit") {
    if (roster.length === 0) return { ok: false as const, error: "Roster is empty - nothing to invoice.", status: 400 };
    const quote = pricing.quote;
    if (quote.totalCents <= 0) return { ok: false as const, error: "Could not price this roster - quote it manually.", status: 400 };
    totalCents = quote.totalCents;
    quoteLines = quote.lines;
    if (quote.rushFeeCents > 0) {
      quoteLines = [...quote.lines, { label: "Two-Week Rush + Shipping Included", quantity: 1, unitPriceCents: quote.rushFeeCents, totalCents: quote.rushFeeCents }];
    }
    if (quote.priorityFeeCents > 0) {
      quoteLines = [...quoteLines, { label: "One-Week Priority Production Premium", quantity: 1, unitPriceCents: quote.priorityFeeCents, totalCents: quote.priorityFeeCents }];
    }
  }
  if (totalCents <= 0) return { ok: false as const, error: "No quoted total on file.", status: 400 };
  // Only describe a fee when we know the breakdown matches the billed total.
  // In particular, a balance uses the accepted price even after a roster edit.
  const brandingFeeCents = totalCents === pricing.quote.totalCents ? pricing.brandingLine?.totalCents : undefined;

  // Rush moves too quickly to safely collect a second payment after production.
  // Existing Rush orders that already paid a deposit still use the balance
  // stage above; every new/unpaid Rush order gets only a pay-in-full link.
  const rushRequiresFullPayment = stage === "deposit" && order.rushShipping;
  const depositCents = stage === "deposit" ? Math.round(totalCents / 2) : order.depositCents ?? Math.round(totalCents / 2);
  const dueCents = rushRequiresFullPayment ? totalCents : stage === "deposit" ? depositCents : totalCents - depositCents;

  if (dueCents <= 0) return { ok: false, status: 409, error: "No unpaid amount remains." };
  // Shipping charged to the customer (final invoice only). The package weight
  // is computed automatically from the roster (we know every item's weight),
  // so shipping is deterministic - no manual entry. "pickup" = $0. A manual
  // shipWeightOz still overrides if ever needed.
  let shipCents = 0;
  // Explicit choice from the modal wins; otherwise a local-pickup order
  // defaults to no shipping.
  // Hats ship in their own box, so a mixed hats+apparel order is TWO parcels
  // - each quoted (and charged) separately. A manual shipWeightOz override is
  // trusted as a single staff-decided parcel.
  const parcelsFor = (): number[] => {
    if (opts.shipWeightOz && opts.shipWeightOz > 0) return [Math.round(opts.shipWeightOz)];
    const p = estimateOrderParcelsOz(roster);
    return [p.apparelOz, p.hatOz].filter((w) => w > 0);
  };
  const chargeAdditionalShipping = shouldChargeAdditionalTeamOrderShipping({
    rushShipping: order.rushShipping,
    localPickup: order.localPickup,
  });
  const wantShip = stage === "balance" && chargeAdditionalShipping;
  if (wantShip) {
    // A pre-set amount is an intentional staff override (for example, a
    // customer-approved rush shipment). Preserve it when the final invoice is
    // generated instead of silently replacing it with the normal ground quote.
    if (order.shippingChargedCents != null && !opts.shipWeightOz) {
      shipCents = order.shippingChargedCents;
    } else {
      const parcels = parcelsFor();
      if (parcels.length > 0) {
        const zip = order.shippingAddress?.postalCode;
        if (!zip) {
          return { ok: false as const, error: "No shipping address on file - collect one or use local pickup.", status: 409 };
        }
        const { quoteShippingCents } = await import("@/lib/ship-quote");
        const quotes = await Promise.all(parcels.map(w => quoteShippingCents(zip, w)));
        shipCents = quotes.reduce((sum, q) => sum + q.chargedCents, 0);
      }
    }
  }

  // The "pay in full" option (offered at the deposit stage) must ALSO include
  // shipping, so paying everything upfront covers it. There's often no address
  // yet at this point, so we charge the weight-based formula amount (a shippo
  // quote if an address happens to be on file); local-pickup orders stay $0.
  let fullShipCents = 0;
  if (stage === "deposit" && chargeAdditionalShipping) {
    // quoteShippingCents falls back to the weight formula when there's no zip
    // on file yet - same per-parcel math either way.
    const zip = order.shippingAddress?.postalCode ?? "";
    const { quoteShippingCents } = await import("@/lib/ship-quote");
    const quotes = await Promise.all(parcelsFor().map(w => quoteShippingCents(zip, w)));
    fullShipCents = quotes.reduce((sum, q) => sum + q.chargedCents, 0);
  }

  // Referral store credit the coach has banked. Applied to the pay-in-full and
  // final-balance links (never the partial 50% deposit), reducing the goods and
  // the tax on them. Capped so at least $1 is still charged, and decremented
  // from the balance in the webhook when the link is actually paid.
  const bankedCredit = customer?.referralCreditCents ?? 0;
  const creditForFull = stage === "deposit" ? teamInvoiceCredit(bankedCredit, totalCents) : 0;
  const creditForBalance = stage === "balance" ? teamInvoiceCredit(bankedCredit, dueCents) : 0;
  const creditAppliedNow = rushRequiresFullPayment ? creditForFull : creditForBalance;


  const profit = reviewTeamPricing(order, pricing, {
    production, request, bankedCredit, locked: stage === "balance",
  });
  if (opts.prepareOnly && !decision && (profit.holds.length || (wantShip && !shipCents && order.shippingChargedCents == null))) {
    return { ok: false, status: 409, error: "Review pricing and shipping before preparing the balance." };
  }
  // Keep an exception scoped to the reviewed product mix and rates. Delivery
  // changes alone may reissue a link, but new pieces need a fresh decision.
  const pricingKey = createHash("sha256").update(JSON.stringify([
    order.id, pricing.quote, profit.lines, profit.costCents, profit.holds, profit.material,
  ])).digest("hex");
  if (mode === "send" && !decision && stage === "deposit" && profit.holds.length) {
    const [last] = await db.select({ action: crmActivity.action, detail: crmActivity.detail }).from(crmActivity)
      .where(and(
        eq(sql`${crmActivity.detail}->>'teamOrderId'`, order.id),
        sql`${crmActivity.action} IN ('Invoice held for review', 'Invoice pricing reviewed')`,
      )).orderBy(desc(crmActivity.createdAt)).limit(1);
    const same = (last?.detail as { pricingKey?: string } | undefined)?.pricingKey === pricingKey;
    if (!(same && last.action === "Invoice pricing reviewed" && order.invoiceUrl && order.quotedTotalCents === totalCents)) {
      if (!same || last.action !== "Invoice held for review") {
        await db.insert(crmActivity).values({
          email: order.contactEmail.trim().toLowerCase(), actor: "Invoicing", action: "Invoice held for review",
          detail: { teamOrderId: order.id, order: order.reference, pricingKey, stage: rushRequiresFullPayment ? "full" : stage,
            warnings: profit.holds },
        });
      }
      // This error can reach a customer-facing delivery route or a designer
      // thread. Only authorized staff should see margins and cost details.
      return { ok: false, status: 409, error: "The order needs a staff pricing review before an invoice can be issued." };
    }
  }
  if (mode === "preview" || decision) {
    const preview: Omit<InvoiceReview, "revision"> = {
      brandingFeeCents,
      existingBalance: !!existing, recipient: order.contactEmail, destination, profit, stage: rushRequiresFullPayment ? "full" : stage,
      dueCents, creditCents: creditAppliedNow, taxCents: skipTax ? 0 : taxCents(dueCents - creditAppliedNow),
      taxExempt: order.taxExempt, shippingCents: shipCents, localPickup: !!order.localPickup, rush: order.rushShipping,
      fullPaymentCents: stage === "deposit" && !rushRequiresFullPayment
        ? totalCents - creditForFull + (skipTax ? 0 : taxCents(totalCents - creditForFull)) + fullShipCents : null,
    };
    const revision = createHash("sha256").update(JSON.stringify([
      order.id, order.teamName, order.reference, order.shippingAddress, order.contactPhone, supersededUrls,
      pricing.quote, totalCents, preview,
    ])).digest("hex");
    if (mode === "preview") return { ok: true, review: { ...preview, revision } };
    if (!decision || decision.revision !== revision) {
      return { ok: false, status: 409, error: "Invoice details changed. Review the updated amounts before sending." };
    }
    if (profit.warnings.length) {
      const reason = decision.reason.trim();
      if (!reason || reason.length > 500) {
        return { ok: false, status: 400, error: "Enter a short internal reason for the pricing exception." };
      }
      // Record the decision separately from delivery. A later transport failure
      // must never appear as a successful invoice in the order history.
      await db.insert(crmActivity).values({
        email: order.contactEmail.trim().toLowerCase(), actor: decision.actor, action: "Invoice pricing reviewed",
        detail: { teamOrderId: order.id, order: order.reference, stage: preview.stage, reason, revision, pricingKey,
          warnings: profit.warnings, goodsCents: profit.goodsCents, productionCents: profit.costCents, totalCents },
      });
    }
  }

  // Plain-English summary shown under the amount on the Stripe checkout page,
  // so the coach sees what the payment buys and how the two stages work - not
  // a bare dollar figure. Goods breakdown comes from the priced quote (deposit
  // stage); the balance link just needs the closing terms.
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const goodsSummary = quoteLines
    .filter((l) => l !== pricing.brandingLine && !/rush order fee|embroider|digitiz/i.test(l.label))
    .map((l) => `${l.quantity}x ${l.label}`)
    .join(", ");
  const balanceRemaining = totalCents - depositCents;
  const withSummary = (terms: string) => [
    goodsSummary && goodsSummary + ".",
    brandingFeeCents && `The order subtotal includes ${money(brandingFeeCents)} for Slugger branding removal.`,
    terms,
  ].filter(Boolean).join(" ");
  const depositDesc = withSummary(
    order.localPickup
      ? `This is your 50% production deposit. The remaining ${money(balanceRemaining)} is billed once your order is ready for pickup. No shipping charge will be added. Production starts as soon as this deposit is paid.`
      : order.rushShipping
      ? `This is your 50% production deposit. The remaining ${money(balanceRemaining)} is billed once your order is ready. Direct shipping is included with Rush, so no additional shipping charge will be added. Production starts as soon as this deposit is paid.`
      : `This is your 50% production deposit. The remaining ${money(balanceRemaining)} plus shipping is billed once your order is ready. Production starts as soon as this deposit is paid.`,
  );
  const fullDesc = withSummary(
    order.localPickup
      ? "Pays your order in full. No shipping charge will be added. We will contact you when the order is ready for pickup in Ocala. Production starts right away."
      : order.rushShipping
      ? "Pays your order in full. Direct shipping is included with Rush, so there is nothing left to collect later. Production starts right away."
      : "Pays your order in full including shipping, so there is nothing left to collect later. Production starts right away.",
  );
  const balanceDesc = withSummary(
    order.localPickup
      ? "Final balance for your order. No shipping charge has been added. We will contact you when the order is ready for pickup in Ocala. This clears your account in full."
      : order.rushShipping
      ? "Final balance for your order. Direct shipping is included with Rush, with no additional shipping charge. This clears your account in full."
      : "Final balance for your order, including shipping. This clears your account in full.",
  );

  try {
    const stripe = getStripe();
    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";
    // An address-only legacy row may be billing data and lacks a confirmed
    // recipient. Collect both at Checkout unless shipping was already explicit.
    const needsAddress = !order.localPickup && !isTeamOrderDiscordShippingConfirmed(order);
    // Use the same destination rule for Stripe, preview and email.
    // creditCents is subtracted from the goods (and the tax base) before the
    // Stripe prices are built, so the customer pays the discounted amount.
    const makeLink = async (name: string, goodsCents: number, linkStage: string, extraMeta: Record<string, string> = {}, shippingCents = 0, creditCents = 0, description?: string) => {
      const netGoods = Math.max(0, goodsCents - creditCents);
      const goodsName = creditCents > 0 ? `${name} (incl. $${(creditCents / 100).toFixed(2)} credit)` : name;
      // Stripe's inline `product_data` on a price does NOT accept a description.
      // To show the order-summary line on checkout we create a real Product with
      // the description, then price it; otherwise a name-only inline product.
      const protectionChargeCents = shippingCents > 0
        ? shippingProtectionCents(totalCents, estimatedPostageFromChargedShipping(shippingCents))
        : 0;
      const tax = skipTax ? 0 : taxCents(netGoods);
      const price = (name: string, amount: number) => stripe.prices.create({
        currency: "usd", unit_amount: amount, product_data: { name },
      });
      // Only the goods price depends on the product description.
      const goods = async () => description
        ? stripe.prices.create({ currency: "usd", unit_amount: netGoods,
            product: (await stripe.products.create({ name: goodsName, description })).id })
        : price(goodsName, netGoods);
      const [goodsPrice, taxPrice, shipPrice, protectionPrice] = await Promise.all([
        goods(), tax > 0 ? price(SALES_TAX_LABEL, tax) : null,
        shippingCents > 0 ? price("Shipping", shippingCents) : null,
        protectionChargeCents > 0 ? createShippingProtectionPrice(stripe, protectionChargeCents, totalCents) : null,
      ]);
      const items = [goodsPrice, taxPrice, shipPrice].flatMap(p => p ? [{ price: p.id, quantity: 1 }] : []);
      return stripe.paymentLinks.create({
        line_items: items,
        ...(protectionPrice ? { optional_items: [{ price: protectionPrice, quantity: 1 }] } : {}),
        restrictions: { completed_sessions: { limit: 1 } },
        ...(needsAddress ? { shipping_address_collection: { allowed_countries: ["US"] } } : {}),
        metadata: {
          kind: "team_order_invoice",
          stage: linkStage,
          teamOrderId: order.id,
          teamName: order.teamName,
          deliveryMethod: order.localPickup ? "pickup" : "direct",
          ...(brandingFeeCents ? { orderBrandingFeeCents: String(brandingFeeCents) } : {}),
          ...(protectionPrice ? {
            shippingProtectionValueCents: String(totalCents),
            shippingProtectionQuotedCents: String(protectionChargeCents),
          } : {}),
          ...(creditCents > 0 ? { creditAppliedCents: String(creditCents) } : {}),
          ...extraMeta,
        },
        after_completion: { type: "redirect", redirect: { url: `${SITE}/checkout/success?session_id={CHECKOUT_SESSION_ID}` } },
      });
    };

    let link: { url: string; id: string; metadata: Record<string,string> };
    let reusable: typeof link | undefined;
    if (existing) {
      // A stored URL alone is insufficient. Never send a paid, retired or
      // stale checkout, even when an old order has matching merchandise.
      for await (const candidate of stripe.paymentLinks.list({active: true, limit: 100})) {
        if (candidate.url !== existing) continue;
        const {data, has_more} = await stripe.paymentLinks.listLineItems(candidate.id, {limit: 100});
        const tax = skipTax ? 0 : taxCents(dueCents - creditForBalance);
        const amount = (label: string) => data.filter(i => i.description === label).reduce((n,i)=>n+i.amount_total,0);
        if (candidate.active && candidate.metadata.teamOrderId === order.id && candidate.metadata.stage === "balance" &&
            (!candidate.metadata.deliveryMethod || candidate.metadata.deliveryMethod === (order.localPickup ? "pickup" : "direct")) &&
            Number(candidate.metadata.creditAppliedCents || 0) === creditForBalance &&
            !has_more && data.every(i=>i.currency === "usd") && amount("Shipping") === shipCents &&
            amount(SALES_TAX_LABEL) === tax && data.reduce((n,i)=>n+i.amount_total,0) === dueCents - creditForBalance + tax + shipCents &&
            !(await stripe.checkout.sessions.list({payment_link:candidate.id,status:"complete",limit:1})).data.length) {
          reusable = candidate;
        }
        break;
      }
      if (!reusable) return { ok:false, status:409, error:"The saved Stripe link is closed or its charges differ. Check the existing payment before resending. No replacement was created." };
    }
    let fullLink = null;
    if (stage === "deposit") {
      if (rushRequiresFullPayment) {
        // Rush has one payment choice only. Stripe stage "full" makes the
        // webhook mark both deposit and balance paid before production starts.
        link = await makeLink(`Rush Order - Pay in Full - ${order.teamName} (${order.reference})`, totalCents, "full", { shipCents: "0" }, 0, creditForFull, fullDesc);
      } else {
        // Standard orders offer a deposit + pay-in-full sibling. Whichever is
        // paid first deactivates the other so nobody can double-pay.
        link = await makeLink(`50% Production Deposit - ${order.teamName} (${order.reference})`, dueCents, "deposit", {}, 0, 0, depositDesc);
        fullLink = await makeLink(`Pay in Full - ${order.teamName} (${order.reference})`, totalCents, "full", { siblingLinkId: link.id, shipCents: String(fullShipCents) }, fullShipCents, creditForFull, fullDesc);
        await stripe.paymentLinks.update(link.id, { metadata: { ...link.metadata, siblingLinkId: fullLink.id } });
      }
    } else if (reusable) {
      link = reusable;
    } else {
      link = await makeLink(`Final Balance - ${order.teamName} (${order.reference})`, dueCents, "balance", {}, shipCents, creditForBalance, balanceDesc);
    }

    const prepared = {ok:true as const,stage,totalCents,dueCents,shipCents,creditAppliedCents:creditAppliedNow,
      taxDueCents:skipTax ? 0 : taxCents(dueCents-creditAppliedNow),invoiceUrl:link.url,emailed:false,teamName:order.teamName,reference:order.reference};
    if (opts.prepareOnly && reusable) return prepared;
    const [saved] = await db
      .update(teamOrders)
      .set({
        ...(stage === "deposit"
          ? { status: "quoted", quotedTotalCents: totalCents, depositCents, invoiceUrl: link.url, fullInvoiceUrl: rushRequiresFullPayment ? link.url : fullLink?.url ?? null }
          : { balanceInvoiceUrl: link.url, shippingChargedCents: shipCents, localPickup: order.localPickup }),
        ...(order.embroideryFeeWaived ? { embroideryFeeWaived: true } : {}),
        // -1 means available in the portal, with no reminder campaign.
        invoiceRemindersSent: opts.prepareOnly ? -1 : 0,
        lastInvoiceReminderAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(teamOrders.id, order.id), sql`${teamOrders.invoicePaidAt} is null`,
        // If approval or another worker won while Stripe prepared the links,
        // retire only our new links. Never email last-minute stale prices.
        eq(teamOrders.whiteLabel, order.whiteLabel),
        stage === "deposit" ? and(
          order.invoiceUrl ? eq(teamOrders.invoiceUrl, order.invoiceUrl) : sql`${teamOrders.invoiceUrl} is null`,
          order.fullInvoiceUrl ? eq(teamOrders.fullInvoiceUrl, order.fullInvoiceUrl) : sql`${teamOrders.fullInvoiceUrl} is null`,
        ) : undefined,
        stage === "balance" ? and(sql`${teamOrders.depositPaidAt} is not null`,
          order.balanceInvoiceUrl ? eq(teamOrders.balanceInvoiceUrl, order.balanceInvoiceUrl) : sql`${teamOrders.balanceInvoiceUrl} is null`) : sql`${teamOrders.depositPaidAt} is null`))
      .returning({id: teamOrders.id});
    if (!saved) {
      if (!reusable) await deactivateSupersededPaymentLinks(stripe, [link.url, fullLink?.url]);
      return { ok:false, status:409, error:"Payment or invoice changed. Refresh the order." };
    }
    if (opts.prepareOnly) return prepared;

    const { scheduleDiscordOrderSummaryRefresh } = await import("@/lib/discord-project-summary");
    scheduleDiscordOrderSummaryRefresh(order.id);
    if (!reusable) await deactivateSupersededPaymentLinks(stripe, supersededUrls);

    // Defense in depth: never let a team name inject URLs or newlines into the
    // outbound SMS body (the name is customer-supplied on public forms).
    const safeTeam = order.teamName.replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, 40) || "your team";
    const sms = stage === "balance" && decision ? Promise.resolve(false) : Promise.resolve(smsIfConsented({
      phone: order.contactPhone,
      optInAt: order.smsOptInAt,
      body:
        rushRequiresFullPayment
          ? `Slugger Athletics: your ${safeTeam} Rush invoice is ready. Full payment starts production: ${link.url}`
          : stage === "deposit"
          ? `Slugger Athletics: your ${safeTeam} invoice is ready. Pay the 50% deposit to start production: ${link.url}`
          : `Slugger Athletics: final balance for ${safeTeam} (${order.reference}) is ready. Pay here: ${link.url}`,
    })).catch(() => false);
    const [emailed] = await Promise.all([emailTeamOrderInvoice({
      to: order.contactEmail,
      teamName: order.teamName,
      reference: order.reference,
      stage: rushRequiresFullPayment ? "full" : stage,
      lines: quoteLines,
      totalCents,
      dueCents,
      taxDueCents: skipTax ? 0 : taxCents(dueCents - creditAppliedNow),
      taxExempt: order.taxExempt,
      shipCents,
      shipBoxes: parcelsFor().length,
      creditAppliedCents: creditAppliedNow,
      payFullCreditCents: creditForFull,
      localPickup: order.localPickup,
      shippingIncludedWithRush: order.rushShipping,
      roster: invoiceRosterEntries(roster),
      payUrl: link.url,
      payFullUrl: fullLink?.url ?? undefined,
      payFullCents: fullLink ? (totalCents - creditForFull) + (skipTax ? 0 : taxCents(totalCents - creditForFull)) + fullShipCents : undefined,
    }), sms]);

    await recordInvoiceEmail(order, rushRequiresFullPayment ? "full" : stage, emailed, db, {
      tax: skipTax ? 0 : taxCents(dueCents - creditAppliedNow), credit: creditAppliedNow,
      fullTax: skipTax ? 0 : taxCents(totalCents - creditForFull), fullCredit: creditForFull,
    });
    return { ok: true as const, stage: rushRequiresFullPayment ? "full" : stage, totalCents, dueCents, shipCents, creditAppliedCents: creditAppliedNow || creditForFull, taxDueCents: skipTax ? 0 : taxCents(dueCents - creditAppliedNow), invoiceUrl: link.url, fullInvoiceUrl: rushRequiresFullPayment ? link.url : fullLink?.url ?? undefined, emailed, teamName: order.teamName, reference: order.reference };
  } catch (e) {
    console.error("send invoice failed:", e);
    return { ok: false as const, error: existing ? "Could not confirm the existing Stripe link. No replacement was created." : "Could not create the invoice", status: 500 };
  }
}

/** Fire-and-forget: auto-send the starting invoice the moment a roster is
 *  submitted, so nobody waits on staff to click a button. Print-file QA
 *  happens AFTER - production doesn't start until the required payment lands.
 *  Skips quietly when the order already has an invoice, can't be priced, or
 *  Stripe is off; failures ping the project's Discord thread for a human. */
export async function autoInvoiceOnSubmit(teamOrderId: string): Promise<void> {
  try {
    const { stripeEnabled } = await import("@/lib/stripe");
    if (!stripeEnabled()) return;
    const db = getDb();
    const [o] = await db
      .select({ id: teamOrders.id, reference: teamOrders.reference, teamName: teamOrders.teamName, status: teamOrders.status, invoiceUrl: teamOrders.invoiceUrl, depositPaidAt: teamOrders.depositPaidAt, rushShipping: teamOrders.rushShipping })
      .from(teamOrders)
      .where(eq(teamOrders.id, teamOrderId))
      .limit(1);
    if (!o || o.status !== "submitted" || o.invoiceUrl || o.depositPaidAt) return;

    const result = await sendTeamOrderInvoice({ teamOrderId, stage: "deposit" });

    // Log the outcome in the same Design Requests thread as the roster.
    const threadId = await ensureTeamOrderDiscordThread(o.id);
    const { postDesignThreadUpdate } = await import("@/lib/discord");
    const money = (c: number) => `$${(c / 100).toFixed(2)}`;
    if (result.ok) {
      const paymentLabel = result.stage === "full" ? "required full payment" : "deposit";
      if (threadId) {
        await postDesignThreadUpdate({
          threadId,
          title: `🧾 ${result.stage === "full" ? "Rush pay-in-full" : "Deposit"} invoice auto-sent - ${o.teamName} (${o.reference})`,
          description: `Roster submitted → ${money(result.totalCents)} total quoted, ${money(result.dueCents)} ${paymentLabel} invoice emailed${result.emailed ? "" : " (email failed - resend from admin)"} automatically. Production starts when it's paid.`,
        });
      }
      console.log(`auto-invoice sent for ${o.reference}: ${money(result.dueCents)} ${paymentLabel}`);
    } else {
      await postDesignThreadUpdate({
        threadId: threadId ?? undefined,
        title: `⚠️ Auto-invoice needs a human - ${o.teamName} (${o.reference})`,
          description: `Roster was submitted but the ${o.rushShipping ? "Rush pay-in-full" : "deposit"} invoice could not be sent automatically: ${result.error} Send it from the admin Team Orders page.`,
        mention: true,
      });
    }
  } catch (e) {
    console.error("autoInvoiceOnSubmit failed:", e);
  }
}

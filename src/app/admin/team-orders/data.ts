import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { crmActivity, crmCosts, customers, designRequests, teamOrders, teamOrderAddons, teamOrderRoster } from "@/db/schema";
import { loadDesignerSchedules } from "@/lib/designer-schedule-store";
import { editableStage } from "@/lib/team-order-stage";
import { reviewTeamPricing } from "@/lib/team-order-profit";
import { computeTeamOrderPricing, estimateOrderWeightOz, estimateOrderParcelsOz } from "@/lib/team-order-pricing";
import { getTeamOrderPaymentSummary } from "@/lib/team-order-payment-state";
import { countRosterPieces, sizeBreakdown, ITEM_TYPES } from "@/lib/order-items";
import { shippingCentsFor } from "@/lib/team-stores";
import { hasOrderTextPermission, orderReplyThreads } from "@/lib/team-order-replies";
import { toE164 } from "@/lib/sms";
import { buildDeliveryTimeline, type DeliveryTier } from "@/lib/delivery-timeline";

type InvoiceLog = {
  teamOrderId?: string;
  stage?: "balance" | "deposit" | "full";
  amounts?: { tax: number; credit: number; fullTax: number; fullCredit: number };
};

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

// The staff page checks access before starting this loader. Only display
// fields and the values needed by existing order actions go to the client.
export async function loadTeamOrders() {
  const db = getDb();
  const [designs, torders, paidAddons] = await Promise.all([
    db
      .select({
        id: designRequests.id,
        reference: designRequests.reference,
        productTypes: designRequests.productTypes,
        jerseyStyle: designRequests.jerseyStyle,
        teamName: designRequests.teamName,
        approvedAt: designRequests.approvedAt,
        neededBy: designRequests.neededBy,
        approvedDesignUrl: designRequests.approvedDesignUrl,
        approvedDesignUrls: designRequests.approvedDesignUrls,
        archivedAt: designRequests.archivedAt,
        updatedAt: designRequests.updatedAt,
      })
      .from(designRequests)
      .orderBy(desc(designRequests.updatedAt)),
    db
      .select({
        id: teamOrders.id,
        reference: teamOrders.reference,
        teamName: teamOrders.teamName,
        status: teamOrders.status,
        contactName: teamOrders.contactName,
        contactEmail: teamOrders.contactEmail,
        contactPhone: teamOrders.contactPhone,
        smsOptInAt: teamOrders.smsOptInAt,
        designPhone: designRequests.contactPhone,
        designOptIn: designRequests.smsOptInAt,
        manageToken: teamOrders.manageToken,
        jerseyStyle: teamOrders.jerseyStyle,
        jerseyMaterial: teamOrders.jerseyMaterial,
        items: teamOrders.items,
        sport: teamOrders.sport,
        whiteLabel: teamOrders.whiteLabel,
        priorityFeeCents: teamOrders.priorityFeeCents,
        rushFeeOverrideCents: teamOrders.rushFeeOverrideCents,
        designerCostCents: teamOrders.designerCostCents,
        production: crmCosts.production,
        bankedCredit: customers.referralCreditCents,
        specSnapshot: teamOrders.specSnapshot,
        rushShipping: teamOrders.rushShipping,
        approvedDesignUrl: teamOrders.approvedDesignUrl,
        timelineStartAt: teamOrders.timelineStartAt,
        turnaroundTier: teamOrders.turnaroundTier,
        requestedInHandAt: teamOrders.requestedInHandAt,
        promisedInHandAt: teamOrders.promisedInHandAt,
        submittedAt: teamOrders.submittedAt,
        localPricing: teamOrders.localPricing,
        embroideryFeeWaived: teamOrders.embroideryFeeWaived,
        taxExempt: teamOrders.taxExempt,
        designRequestId: teamOrders.designRequestId,
        designerNote: teamOrders.designerNote,
        source: teamOrders.source,
        printFileUrl: teamOrders.printFileUrl,
        printFileVerifiedAt: teamOrders.printFileVerifiedAt,
        quotedTotalCents: teamOrders.quotedTotalCents,
        invoiceUrl: teamOrders.invoiceUrl,
        depositCents: teamOrders.depositCents,
        depositPaidAt: teamOrders.depositPaidAt,
        balanceInvoiceUrl: teamOrders.balanceInvoiceUrl,
        invoicePaidAt: teamOrders.invoicePaidAt,
        shippingAddress: teamOrders.shippingAddress,
        shipCarrier: teamOrders.shipCarrier,
        shipTransactionId: teamOrders.shipTransactionId,
        additionalShipments: teamOrders.additionalShipments,
        trackingNumber: teamOrders.trackingNumber,
        labelUrl: teamOrders.labelUrl,
        shippedAt: teamOrders.shippedAt,
        deliveredAt: teamOrders.deliveredAt,
        shippingChargedCents: teamOrders.shippingChargedCents,
        shippingProtectionCents: teamOrders.shippingProtectionCents,
        shippingProtectionValueCents: teamOrders.shippingProtectionValueCents,
        shippingProtectionCoveredCents: teamOrders.shippingProtectionCoveredCents,
        paymentNote: teamOrders.paymentNote,
        localPickup: teamOrders.localPickup,
        customJerseyCents: teamOrders.customJerseyCents,
        inboundCarrier: teamOrders.inboundCarrier,
        inboundTrackingNumber: teamOrders.inboundTrackingNumber,
        inboundTrackingAddedAt: teamOrders.inboundTrackingAddedAt,
        archivedAt: teamOrders.archivedAt,
        archivedNote: teamOrders.archivedNote,
        createdAt: teamOrders.createdAt,
        updatedAt: teamOrders.updatedAt,
      })
      .from(teamOrders)
      .leftJoin(designRequests, eq(teamOrders.designRequestId, designRequests.id))
      .leftJoin(customers, eq(customers.email, sql`lower(trim(${teamOrders.contactEmail}))`))
      .leftJoin(crmCosts, and(eq(crmCosts.kind, "team"), eq(crmCosts.recordId, teamOrders.id)))
      .orderBy(desc(teamOrders.updatedAt)),
    db
      .select({
        teamOrderId: teamOrderAddons.teamOrderId,
        rows: teamOrderAddons.rows,
        totalCents: teamOrderAddons.totalCents,
        paidTotalCents: teamOrderAddons.paidTotalCents,
        paidAt: teamOrderAddons.paidAt,
      })
      .from(teamOrderAddons)
      .where(eq(teamOrderAddons.status, "paid"))
      .orderBy(desc(teamOrderAddons.paidAt)),
  ]);

  // Paid add-ons grouped by their parent team order, so each order can show
  // the extra players (name / # / size) that were added after the fact.
  type AddonView = { rows: typeof paidAddons[number]["rows"]; totalCents: number; paidTotalCents: number | null };
  const addonsByOrder = new Map<string, AddonView[]>();
  for (const a of paidAddons) {
    const list = addonsByOrder.get(a.teamOrderId) ?? [];
    list.push({ rows: a.rows, totalCents: a.totalCents, paidTotalCents: a.paidTotalCents });
    addonsByOrder.set(a.teamOrderId, list);
  }

  const activeDesigns = designs.filter((d) => !d.archivedAt);
  const finalMockupsByDesign = new Map(
    designs.map((design) => [
      design.id,
      Array.from(new Set([
        ...(design.approvedDesignUrls ?? []),
        ...(design.approvedDesignUrl ? [design.approvedDesignUrl] : []),
      ])),
    ]),
  );
  // Designs a standalone order can be manually linked to.
  const linkableDesigns = activeDesigns.map((d) => ({ id: d.id, teamName: d.teamName, reference: d.reference }));
  const activeOrders = torders.filter((o) => !o.archivedAt);
  const ids = activeOrders.map(order => order.id);
  // Batch the roster reads instead of opening one connection per order. A
  // failed read must not turn into a misleading quantity or quote of zero.
  const [threads, rosterRows, emails, schedules] = await Promise.all([
    orderReplyThreads(activeOrders.map(o => toE164(o.contactPhone)).filter((p): p is string => !!p)),
    ids.length ? db.select({
      teamOrderId: teamOrderRoster.teamOrderId,
      size: teamOrderRoster.size, sizes: teamOrderRoster.sizes, quantity: teamOrderRoster.quantity,
      playerName: teamOrderRoster.playerName, playerNumber: teamOrderRoster.playerNumber,
      filledBy: teamOrderRoster.filledBy,
    }).from(teamOrderRoster).where(inArray(teamOrderRoster.teamOrderId, ids))
      .orderBy(asc(teamOrderRoster.position), asc(teamOrderRoster.createdAt)).catch(() => null) : [],
    ids.length ? db.select({ email: crmActivity.email, at: crmActivity.createdAt, action: crmActivity.action, detail: crmActivity.detail })
      .from(crmActivity).where(and(inArray(crmActivity.action, ["Invoice email accepted", "Invoice email unconfirmed"]),
        inArray(sql`${crmActivity.detail}->>'teamOrderId'`, ids)))
      .orderBy(desc(crmActivity.createdAt)).catch(() => []) : [],
    loadDesignerSchedules({ teamOrderIds: ids }).catch(() => null),
  ]);
  const rosters = new Map<string, NonNullable<typeof rosterRows>[number][]>();
  for (const row of rosterRows ?? []) {
    const roster = rosters.get(row.teamOrderId) ?? [];
    roster.push(row);
    rosters.set(row.teamOrderId, roster);
  }
  const contacts = new Map(activeOrders.map(o => [o.id, o.contactEmail.trim().toLowerCase()]));
  type EmailEvent = { at: Date; accepted: boolean; stage: NonNullable<InvoiceLog["stage"]>; amounts: InvoiceLog["amounts"] };
  const events = new Map<string, EmailEvent[]>();
  for (const email of emails) {
    const detail = email.detail as InvoiceLog | null;
    if (!detail?.teamOrderId || !detail.stage || contacts.get(detail.teamOrderId) !== email.email) continue;
    const list = events.get(detail.teamOrderId) ?? [];
    list.push({ at: email.at, accepted: email.action === "Invoice email accepted", stage: detail.stage, amounts: detail.amounts });
    events.set(detail.teamOrderId, list);
  }
  const designsById = new Map(activeDesigns.map((design) => [design.id, design]));
  const orderTimelines = new Map(
    activeOrders.map((order) => {
      const design = order.designRequestId ? designsById.get(order.designRequestId) : null;
      return [
        order.id,
        buildDeliveryTimeline({
          approvedAt: design?.approvedAt ?? (order.approvedDesignUrl ? order.submittedAt : null),
          rosterSubmittedAt: order.submittedAt ?? (order.depositPaidAt ? order.depositPaidAt : null),
          depositPaidAt: order.depositPaidAt ?? order.invoicePaidAt,
          timelineStartAt: order.timelineStartAt,
          fallbackStartAt: (["in_production", "paid", "shipped"] as string[]).includes(order.status)
            ? (order.depositPaidAt ?? order.invoicePaidAt ?? order.createdAt)
            : null,
          requestedInHandAt: order.requestedInHandAt ?? design?.neededBy,
          promisedInHandAt: order.promisedInHandAt,
          tier: (order.turnaroundTier as DeliveryTier | null) ?? undefined,
          rush: order.rushShipping,
          localPickup: order.localPickup,
        }),
      ] as const;
    }),
  );
  const archivedOrders = torders.filter(o => o.archivedAt);
  // Price each unpaid team order from its roster so "Send invoice" can show
  // the number upfront, and count in-house pieces (hats we embroider in
  // Ocala) so they stay visible until shipped - the factory shipment won't
  // contain them.
  const pricingIssues = new Map<string, string>();
  const orderEstimates = new Map<string, number>();
  // Shipping estimate (formula: carrier cost from roster weight + margin).
  // The real number comes from a live rate when the balance invoice is sent;
  // this keeps the expected charge visible up front. Pickup = $0.
  const pieceCounts = new Map<string, number>();
  const shipEstimates = new Map<string, number>();
  const inHouseWork = new Map<string, string>(); // order id -> "11× Snapback Hat"
  // Pre-fill the shipping-label weight from the roster so the label dialog never
  // falls back to its 2 lb default. Hats ship in their own box, so the primary
  // label suggests the apparel weight and the second label the hat weight.
  const labelWeights = new Map<string, { primaryLb: number; hatLb?: number }>();
  // Orders with any name/number on the roster need print-file QA before
  // production; plain-gear orders skip that gate entirely.
  const personalizedOrders = new Set<string>();
  if (rosterRows) for (const o of activeOrders) {
    try {
      const roster = rosters.get(o.id) ?? [];
      pieceCounts.set(o.id, countRosterPieces(roster, o.items));
      if (!roster.length) continue;
      if (roster.some((r) => (r.playerName ?? "").trim() || (r.playerNumber ?? "").trim())) {
        personalizedOrders.add(o.id);
      }
      const parcels = estimateOrderParcelsOz(roster);
      if (parcels.apparelOz + parcels.hatOz > 0) {
        const twoBoxes = parcels.apparelOz > 0 && parcels.hatOz > 0;
        labelWeights.set(o.id, {
          primaryLb: Math.max(1, Math.round(((parcels.apparelOz || parcels.hatOz) / 16) * 10) / 10),
          hatLb: twoBoxes ? Math.max(1, Math.round((parcels.hatOz / 16) * 10) / 10) : undefined,
        });
      }
      if (!(o.status === "paid" || o.invoicePaidAt)) {
        const pricing = computeTeamOrderPricing(o, roster);
        orderEstimates.set(o.id, pricing.quote.totalCents);
        if (o.status !== "shipped" && !o.shippedAt) {
          const check = reviewTeamPricing(o, pricing, { production: o.production, bankedCredit: o.bankedCredit, locked: !!o.depositPaidAt,
            request: o.designRequestId ? designsById.get(o.designRequestId) : null });
          if (check.warnings.length) {
            const paused = check.holds.length && o.status === "submitted" && !o.invoiceUrl && !o.depositPaidAt;
            pricingIssues.set(o.id, paused ? "Invoice paused" : check.listGapCents
              ? money(check.listGapCents) + " below list" : "Check pricing");
          }
        }
        const weightOz = estimateOrderWeightOz(roster);
        if (weightOz > 0) shipEstimates.set(o.id, shippingCentsFor(weightOz));
      }
      if (!o.shippedAt) {
        // In-house items (hats) broken down BY SIZE so staff can order blanks:
        // e.g. "Fitted Hat: 5 S/M, 2 L/XL, 3 XXL".
        const inHouseKeys = ITEM_TYPES.filter((t) => t.inHouse).map((t) => t.key);
        const bd = sizeBreakdown(roster, inHouseKeys);
        if (bd.length) {
          inHouseWork.set(
            o.id,
            bd.map((b) => `${b.label}: ${b.parts.map((p) => `${p.n} ${p.size}`).join(", ")} (${b.total})`).join(" · "),
          );
        }
      }
    } catch { pricingIssues.set(o.id, "Check roster"); }
  }

  const rows = activeOrders.map(o => {
    const thread = threads.get(toE164(o.contactPhone) ?? "");
    const permission = hasOrderTextPermission(o);
    const reply = !permission ? thread?.reply : undefined;
    const textIssue = !toE164(o.contactPhone) ? "SMS unavailable · check phone number"
      : thread?.blocked ? "Customer opted out of texts."
      : !permission && !reply ? "No inbound SMS or opt-in on file. Use email." : undefined;
    const pieces = pieceCounts.get(o.id);
    const estimate = o.quotedTotalCents ?? orderEstimates.get(o.id);
    const deposit = o.depositCents ?? (estimate ? Math.round(estimate / 2) : 0);
    const payment = getTeamOrderPaymentSummary({ ...o, totalCents: estimate ?? null, depositCents: deposit });
    const paid = payment.paidInFull;
    const stage = editableStage(o);
    const balanceDue = payment.balanceCents;
    const fulfilled = o.status === "shipped" || Boolean(o.shippedAt);
    const timeline = orderTimelines.get(o.id)!;
    const finalMockups = Array.from(new Set([
      ...(o.designRequestId ? finalMockupsByDesign.get(o.designRequestId) ?? [] : []),
      ...(o.approvedDesignUrl ? [o.approvedDesignUrl] : []),
    ]));
    const a = o.shippingAddress;
    const shippingAddress = a ? {
      name: a.name, line1: a.line1, line2: a.line2, city: a.city, state: a.state,
      postalCode: a.postalCode, country: a.country, confirmationSource: a.confirmationSource,
    } : null;
    const invoiceEvents = events.get(o.id) ?? [];
    const invoiceStage = o.depositPaidAt ? "balance" : o.rushShipping ? "full" : "deposit";
    const lastEmail = invoiceEvents.find(e => e.stage === invoiceStage);
    const pricingIssue = pricingIssues.get(o.id);
    const needsRequote = Boolean(!paid && !fulfilled && o.quotedTotalCents &&
      orderEstimates.has(o.id) && orderEstimates.get(o.id) !== o.quotedTotalCents);
    const printReview = Boolean(o.designRequestId && !o.printFileVerifiedAt && personalizedOrders.has(o.id));
    const ready = (paid && !fulfilled && o.status !== "in_production") || (o.localPickup && fulfilled && !o.deliveredAt);
    const needsAction = o.status !== "cancelled" && (
      ready || !!pricingIssue || needsRequote || (fulfilled && !paid) ||
      (!paid && (o.status === "submitted" || !!o.depositPaidAt || lastEmail?.accepted === false)) ||
      (o.status === "in_production" && (printReview || !o.inboundTrackingNumber))
    );
    return {
      o: {
        id: o.id, reference: o.reference, teamName: o.teamName, status: o.status, sport: o.sport,
        contactName: o.contactName, contactEmail: o.contactEmail, contactPhone: o.contactPhone,
        source: o.source, designRequestId: o.designRequestId, designerNote: o.designerNote,
        localPickup: o.localPickup, rushShipping: o.rushShipping, shippingAddress,
        trackingNumber: o.trackingNumber, labelUrl: o.labelUrl, shipCarrier: o.shipCarrier,
        additionalShipments: o.additionalShipments, shipTransactionId: o.shipTransactionId,
        inboundTrackingNumber: o.inboundTrackingNumber, inboundCarrier: o.inboundCarrier,
        inboundTrackingAddedAt: o.inboundTrackingAddedAt, shippingChargedCents: o.shippingChargedCents,
        shippingProtectionCents: o.shippingProtectionCents, shippingProtectionCoveredCents: o.shippingProtectionCoveredCents,
        shippingProtectionValueCents: o.shippingProtectionValueCents, hasManageLink: !!o.manageToken,
        jerseyStyle: o.jerseyStyle, customJerseyCents: o.customJerseyCents, localPricing: o.localPricing, taxExempt: o.taxExempt,
        quotedTotalCents: o.quotedTotalCents, hasInvoice: !!o.invoiceUrl, balanceInvoiceUrl: o.balanceInvoiceUrl,
        invoicePaidAt: o.invoicePaidAt, depositPaidAt: o.depositPaidAt, paymentNote: o.paymentNote,
        createdAt: o.createdAt, updatedAt: o.updatedAt, submittedAt: o.submittedAt,
        shippedAt: o.shippedAt, deliveredAt: o.deliveredAt, printFileVerifiedAt: o.printFileVerifiedAt,
      },
      schedule: schedules?.get(o.id),
      pricingIssue, printReview, needsRequote, needsAction, ready, permission, reply, textIssue,
      latestInbound: thread?.reply, invoiceEvents, lastEmail, pieces, estimate, deposit, paid,
      stage, balanceDue, fulfilled, timeline, finalMockups, rosterEstimate: orderEstimates.get(o.id),
      addons: addonsByOrder.get(o.id), weights: labelWeights.get(o.id),
      shippingEstimate: shipEstimates.get(o.id), inHouse: inHouseWork.get(o.id),
    };
  });
  return { rows, linkableDesigns, archivedOrders };
}

export type OrderQueueData = Pick<Awaited<ReturnType<typeof loadTeamOrders>>, "rows" | "linkableDesigns">;

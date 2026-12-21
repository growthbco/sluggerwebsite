type PaymentEvidence = {
  invoicePaidAt?: Date | string | null;
};

/** Full and offline balance payments record this timestamp; shipping does not. */
export function isTeamOrderPaidInFull(order: PaymentEvidence): boolean {
  return Boolean(order.invoicePaidAt);
}

/** Order amounts before tax/shipping, using recorded payments, not fulfillment. */
export function getTeamOrderPaymentSummary(order: PaymentEvidence & {
  depositPaidAt?: Date | string | null;
  depositCents: number;
  totalCents: number | null;
}) {
  const paidInFull = isTeamOrderPaidInFull(order);
  const paidCents = paidInFull
    ? order.totalCents
    : order.depositPaidAt ? order.depositCents : 0;
  const balanceCents = order.totalCents == null
    ? null
    : paidInFull ? 0 : Math.max(0, order.totalCents - (paidCents ?? 0));

  return { paidInFull, paidCents, balanceCents };
}

/** Goods receipts only. Stripe and offline full payments write the same
 * instant to both fields. Legacy full payments only have invoicePaidAt.
 * Two distinct payment events can be seconds apart and cross a month. */
export function teamOrderReceipts(order: {
  quotedTotalCents: number | null;
  depositCents: number | null;
  depositPaidAt: Date | null;
  invoicePaidAt: Date | null;
}) {
  const receipts: { stage: "deposit" | "balance" | "full"; at: Date; cents: number }[] = [];
  const { depositPaidAt, invoicePaidAt } = order;
  const total = order.quotedTotalCents ?? 0;
  let deposit = 0;
  if (depositPaidAt && (!invoicePaidAt || depositPaidAt < invoicePaidAt)) {
    // Old invoices used the standard split. A saved custom deposit takes priority.
    deposit = order.depositCents ?? Math.round(total / 2);
    if (deposit > 0) receipts.push({ stage: "deposit", at: depositPaidAt, cents: deposit });
  }
  if (invoicePaidAt && total > deposit) {
    receipts.push({ stage: deposit > 0 ? "balance" : "full", at: invoicePaidAt, cents: total - deposit });
  }
  return receipts;
}

const monthFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit",
});

/** Match the Payments page's Eastern calendar even when the server uses UTC. */
export function paymentMonth(at: Date): string {
  const parts = monthFormatter.formatToParts(at);
  return parts.find((p) => p.type === "year")!.value + "-" + parts.find((p) => p.type === "month")!.value;
}

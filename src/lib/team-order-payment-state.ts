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

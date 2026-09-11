type RevisionLockableDesign = { status: string };

type RevisionLockableOrder = {
  status: string;
  depositPaidAt?: Date | string | null;
  invoicePaidAt?: Date | string | null;
};

/** Current workflow state governs the lock. Historical approval fields may
 * remain on a reopened, partially approved proof and must not block its review.
 * A linked funded/production order is still a hard stop for customer changes. */
export function getDesignRevisionLockMessage(
  design: RevisionLockableDesign,
  linkedOrders: readonly RevisionLockableOrder[] = [],
): string | null {
  if (design.status === "cancelled") {
    return "This design request was cancelled, so changes are locked. Contact Slugger Athletics for help.";
  }
  if (design.status === "approved" || design.status === "ordered") {
    return "This design has already been approved, so changes are locked. Contact Slugger Athletics if an urgent correction is needed.";
  }
  if (linkedOrders.some((order) => order.depositPaidAt || order.invoicePaidAt
    || order.status === "paid" || order.status === "in_production" || order.status === "shipped")) {
    return "A linked order has been paid or moved into production or shipping, so design changes are locked. Contact Slugger Athletics if an urgent correction is needed.";
  }
  return null;
}

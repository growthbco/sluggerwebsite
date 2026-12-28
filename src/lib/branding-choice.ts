import { WHITE_LABEL_MIN_CENTS, WHITE_LABEL_PER_PIECE_CENTS } from "./team-order-pricing";

// A price or scope change needs a new version before accepting more paid choices.
export const BRANDING_CONSENT_VERSION = "sa-branding-v1";
export const BRANDING_RATE = "$" + (WHITE_LABEL_PER_PIECE_CENTS / 100).toFixed(2);
export const BRANDING_MINIMUM = "$" + (WHITE_LABEL_MIN_CENTS / 100);
export const BRANDING_PRICE = BRANDING_RATE + " per piece with a " + BRANDING_MINIMUM + " minimum per order";

export function isBrandingProject(productTypes?: readonly string[] | null) {
  // Older briefs without product selections provision a jersey.
  return !productTypes?.length || productTypes.some(p => /jersey|shirt/i.test(p));
}

type BrandingOrder = {
  status?: string;
  invoiceUrl?: string | null;
  fullInvoiceUrl?: string | null;
  balanceInvoiceUrl?: string | null;
  depositPaidAt?: Date | null;
  invoicePaidAt?: Date | null;
  quotedTotalCents?: number | null;
};

export function isBrandingLocked(order?: BrandingOrder | null) {
  return Boolean(order && (!["draft","collecting"].includes(order.status ?? "") ||
    order.invoiceUrl || order.fullInvoiceUrl || order.balanceInvoiceUrl ||
    order.depositPaidAt || order.invoicePaidAt || order.quotedTotalCents != null));
}

export function brandingConsent(remove: boolean) {
  return remove
    ? "I agree to pay " + BRANDING_PRICE + " to remove all Slugger branding from the finished gear."
    : "I understand my jerseys will include the SA back logo, Slugger neck label and front size tag, even if the proof omits them.";
}

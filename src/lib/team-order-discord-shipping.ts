import { formatRequestedDate } from "./delivery-timeline";

/** A destination explicitly supplied as shipping details, never a billing fallback.
 * Provenance lives inside the existing JSON column; old address-only rows remain
 * readable but are not silently treated as confirmed shipping instructions. */
export type TeamOrderShippingAddress = {
  name?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  confirmationSource?: "stripe_checkout_shipping";
  checkoutSessionId?: string;
};

type CheckoutShippingDetails = {
  name?: string | null;
  address?: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    postal_code?: string | null;
    country?: string | null;
  } | null;
};

/** Structural subset supports both pre-Basil webhooks and current Stripe SDKs. */
type ShippingCheckoutSession = {
  id: string;
  shipping_details?: CheckoutShippingDetails | null;
  collected_information?: { shipping_details?: CheckoutShippingDetails | null } | null;
  shipping_cost?: { amount_total: number; shipping_rate?: unknown } | null;
};

export type TeamOrderDiscordDelivery = {
  localPickup?: boolean;
  rushShipping?: boolean;
  shippingAddress?: TeamOrderShippingAddress | null;
};

export type TeamOrderDiscordTiming = {
  requestedInHandAt?: Date | string | null;
  promisedInHandAt?: Date | string | null;
};

export function buildTeamOrderDiscordTimingFields(timing: TeamOrderDiscordTiming) {
  const date = (value?: Date | string | null): Date | null => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const requested = date(timing.requestedInHandAt);
  const promised = date(timing.promisedInHandAt);
  return [
    {
      name: "📅 Customer requested in-hand",
      value: requested ? `${formatRequestedDate(requested)} — customer request, not a promised date.` : "Not provided — confirm the customer's needed-by date.",
      inline: false,
    },
    ...(promised ? [{ name: "📅 Promised in-hand", value: formatRequestedDate(promised), inline: false }] : []),
  ];
}

function clean(value: string | null | undefined): string | undefined {
  return value?.replace(/\s+/g, " ").trim() || undefined;
}

export function getCheckoutShippingAddress(session: ShippingCheckoutSession): TeamOrderShippingAddress | undefined {
  // Prefer the current field if supplied. An incomplete new destination must
  // trigger a warning, not quietly fall back to an older or billing address.
  const details = session.collected_information?.shipping_details ?? session.shipping_details;
  if (!details) return undefined;
  return {
    name: clean(details.name),
    line1: clean(details.address?.line1),
    line2: clean(details.address?.line2),
    city: clean(details.address?.city),
    state: clean(details.address?.state),
    postalCode: clean(details.address?.postal_code),
    country: clean(details.address?.country)?.toUpperCase(),
    confirmationSource: "stripe_checkout_shipping",
    checkoutSessionId: session.id,
  };
}

/** New invoice links explicitly record the selected fulfillment method. Older
 * links have no such metadata and must leave the saved order choice unchanged. */
export function getCheckoutLocalPickup(session: { metadata?: Record<string, string | undefined> | null }): boolean | undefined {
  if (session.metadata?.deliveryMethod === "pickup") return true;
  if (session.metadata?.deliveryMethod === "direct") return false;
  return undefined;
}

/** Separate add-on checkouts offer exactly a paid shipping rate or free pickup.
 * The collected address alone cannot identify that choice. Combined add-ons
 * reuse the original destination; separate shipments never borrow it. */
export function getAddonDiscordDelivery(
  session: ShippingCheckoutSession,
  order: TeamOrderDiscordDelivery,
): TeamOrderDiscordDelivery {
  if (session.shipping_cost?.shipping_rate) {
    if (session.shipping_cost.amount_total === 0) return { localPickup: true };
    if (session.shipping_cost.amount_total > 0) {
      return { localPickup: false, rushShipping: false, shippingAddress: getCheckoutShippingAddress(session) };
    }
  }
  if (session.shipping_cost || getCheckoutShippingAddress(session)) {
    return {}; // Collected details with no confirmed delivery choice: hold.
  }
  return order;
}

function confirmedDestination(address: TeamOrderShippingAddress | null | undefined): string | undefined {
  if (address?.confirmationSource !== "stripe_checkout_shipping" || !clean(address.checkoutSessionId)) return undefined;
  const name = clean(address.name);
  const line1 = clean(address.line1);
  const city = clean(address.city);
  const state = clean(address.state);
  const postalCode = clean(address.postalCode);
  const country = clean(address.country)?.toUpperCase();
  if (!name || !line1 || !city || !postalCode || !country) return undefined;
  if (["US", "CA", "AU"].includes(country) && !state) return undefined;
  const destination = [
    name,
    line1,
    clean(address.line2),
    `${city}${state ? `, ${state}` : ""} ${postalCode}`,
    country,
  ].filter(Boolean).join("\n");
  // Do not truncate an address into something that looks safe to ship to.
  return destination.length <= 800 ? destination : undefined;
}

export function isTeamOrderDiscordShippingConfirmed(delivery: TeamOrderDiscordDelivery): boolean {
  return delivery.localPickup === false && Boolean(confirmedDestination(delivery.shippingAddress));
}

export function buildTeamOrderDiscordShippingField(delivery: TeamOrderDiscordDelivery): {
  name: string;
  value: string;
  inline: false;
} {
  if (delivery.localPickup === true) {
    return { name: "📦 Delivery — local pickup", value: "Free local pickup · Ocala. Do not ship to the customer.", inline: false };
  }
  if (delivery.localPickup !== false) {
    return { name: "⚠️ Delivery needs confirmation", value: "Delivery method is not confirmed. DO NOT SHIP until staff confirms the method, recipient, and full destination.", inline: false };
  }
  const destination = confirmedDestination(delivery.shippingAddress);
  const service = delivery.rushShipping ? "Direct shipping is included with Rush.\n\n" : "";
  return destination
    ? { name: "📦 DIRECT SHIPPING — SHIP TO", value: `${service}${destination}\n\nPayment-time destination. Use the latest order shipping details before buying a label.`, inline: false }
    : {
        name: "⚠️ DIRECT SHIPPING — ADDRESS NOT CONFIRMED",
        value: `${service}DO NOT SHIP. The shipping recipient or full address is missing, incomplete, or not explicitly confirmed. Staff must confirm the destination; do not use the billing address or assume the order contact is the recipient.`,
        inline: false,
      };
}

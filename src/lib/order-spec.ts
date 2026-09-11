import {
  JERSEY_MATERIALS,
  countRosterPieces,
  itemLabel,
  resolveJerseyMaterial,
  sizeBreakdown,
} from "@/lib/order-items";
import type { TeamOrderQuote } from "@/lib/team-order-pricing";
import { isNamePlacement, namePlacementLabel, resolveNamePlacement, type NamePlacement, type NamePlacementOrder } from "@/lib/name-placement";

export type CustomerOrderSpec = {
  version: 1;
  teamName: string;
  products: string[];
  jerseyStyle: string | null;
  jerseyMaterial: string | null;
  colors: string | null;
  /** Optional for version-1 snapshots accepted before explicit placement existed. */
  namePlacement?: NamePlacement | null;
  namePlacementLabel?: string;
  designs: { label: string; image: string }[];
  serviceLevel: "Standard" | "Rush" | "Priority";
  productionWindow: string;
  requestedInHandDate: string | null;
  deliveryMethod: "Ship directly to me" | "Free local pickup in Ocala";
  athleteCount: number;
  pieceCount: number;
  sizes: { label: string; parts: { size: string; quantity: number }[] }[];
  priceLines: { label: string; quantity: number; unitPriceCents: number; totalCents: number }[];
  rushFeeCents: number;
  priorityFeeCents: number;
  merchandiseSubtotalCents: number;
  taxAndShipping: string;
};

type SpecOrder = {
  teamName: string;
  items?: string[] | null;
  sport?: string | null;
  jerseyStyle?: string | null;
  jerseyMaterial?: string | null;
  turnaroundTier?: string | null;
  rushShipping?: boolean | null;
  localPickup?: boolean | null;
  requestedInHandAt?: Date | null;
  approvedDesignUrl?: string | null;
  requiresNames?: boolean | null;
  namePlacement?: string | null;
};

type SpecRosterRow = {
  id?: string;
  playerName?: string | null;
  playerNumber?: string | null;
  size?: string | null;
  sizes?: Record<string, string> | null;
  quantity?: number | null;
};

type SpecDesign = {
  colors?: string | null;
  designs?: { label: string; image: string }[] | null;
  neededBy?: Date | null;
};

function dateOnly(value?: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Display a later staff-authorized Rush service change without rewriting the
 * customer's accepted merchandise, pricing, artwork, or stored snapshot. */
export function applyStaffRushServiceDisplay(
  savedSpec: CustomerOrderSpec,
  liveSpec: CustomerOrderSpec,
  order: { rushShipping?: boolean | null; rushFeeOverrideCents?: number | null },
): CustomerOrderSpec {
  const override = order.rushFeeOverrideCents;
  if (!order.rushShipping || typeof override !== "number"
    || !Number.isSafeInteger(override) || override < 0) return savedSpec;
  return {
    ...savedSpec,
    serviceLevel: liveSpec.serviceLevel,
    productionWindow: liveSpec.productionWindow,
    requestedInHandDate: liveSpec.requestedInHandDate,
    deliveryMethod: liveSpec.deliveryMethod,
    taxAndShipping: liveSpec.taxAndShipping,
  };
}

/** Show the customer's latest explicit pre-payment placement choice after
 * payment too. Preserve the stored acceptance snapshot and all other terms;
 * legacy orders without a structured choice keep their historical display. */
export function applyNamePlacementDisplay(
  savedSpec: CustomerOrderSpec,
  order: NamePlacementOrder,
): CustomerOrderSpec {
  if (!isNamePlacement(order.namePlacement)) return savedSpec;
  return {
    ...savedSpec,
    namePlacement: resolveNamePlacement(order),
    namePlacementLabel: namePlacementLabel(order),
  };
}

export function serviceLevelForOrder(
  order: SpecOrder,
  rushFeeCents?: number,
): Pick<CustomerOrderSpec, "serviceLevel" | "productionWindow"> {
  if (order.turnaroundTier === "priority") {
    return { serviceLevel: "Priority", productionWindow: "1 week after all production requirements are complete; manually approved premium" };
  }
  if (order.turnaroundTier === "rush" || order.rushShipping) {
    if (rushFeeCents === 0) {
      return { serviceLevel: "Rush", productionWindow: "2 weeks after final artwork approval, final roster, and full payment; Rush fee waived; direct shipping included. Carrier transit follows production; availability must be confirmed." };
    }
    const fee = rushFeeCents && rushFeeCents > 0
      ? `$${(rushFeeCents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
      : "$100 for 1–49 pieces; $150 for 50+ pieces";
    return { serviceLevel: "Rush", productionWindow: `2 weeks after final artwork approval, final roster, and full payment; ${fee} includes shipping. Carrier transit follows production; availability must be confirmed.` };
  }
  return { serviceLevel: "Standard", productionWindow: "3 weeks after approved artwork, final roster, and deposit" };
}

export function buildCustomerOrderSpec(
  order: SpecOrder,
  roster: SpecRosterRow[],
  design: SpecDesign | null | undefined,
  quote: TeamOrderQuote,
): CustomerOrderSpec {
  const items = order.items?.length ? order.items : ["jersey"];
  const resolvedMaterial = resolveJerseyMaterial(order.jerseyMaterial, order.jerseyStyle, order.sport);
  const material = resolvedMaterial
    ? JERSEY_MATERIALS.find((entry) => entry.key === resolvedMaterial)?.label ?? resolvedMaterial
    : null;
  const athletes = new Set(
    roster.map((row, index) => {
      const name = (row.playerName ?? "").trim().toLowerCase();
      const number = (row.playerNumber ?? "").trim().toLowerCase();
      return name || number ? `${name}|${number}` : row.id ?? `row:${index}`;
    }),
  );
  const service = serviceLevelForOrder(order, quote.rushFeeCents);

  return {
    version: 1,
    teamName: order.teamName,
    products: items.map(itemLabel),
    jerseyStyle: order.jerseyStyle ?? null,
    jerseyMaterial: material,
    colors: design?.colors ?? null,
    namePlacement: resolveNamePlacement(order),
    namePlacementLabel: namePlacementLabel(order),
    designs: (design?.designs?.length
      ? design.designs
      : order.approvedDesignUrl
        ? [{ label: "Approved design", image: order.approvedDesignUrl }]
        : []
    ).map(({ label, image }) => ({ label, image })),
    ...service,
    requestedInHandDate: dateOnly(order.requestedInHandAt ?? design?.neededBy),
    deliveryMethod: order.localPickup ? "Free local pickup in Ocala" : "Ship directly to me",
    athleteCount: athletes.size,
    pieceCount: countRosterPieces(roster, items),
    sizes: sizeBreakdown(roster, items, order.sport).map((entry) => ({
      label: entry.label,
      parts: entry.parts.map((part) => ({ size: part.size, quantity: part.n })),
    })),
    priceLines: quote.lines,
    rushFeeCents: quote.rushFeeCents,
    priorityFeeCents: quote.priorityFeeCents,
    merchandiseSubtotalCents: quote.totalCents,
    taxAndShipping: order.localPickup
      ? "Tax is calculated on the invoice; local pickup has no shipping charge."
      : order.rushShipping
        ? "Tax is calculated on the invoice; direct shipping is included with Rush."
        : "Tax and shipping are calculated separately on the invoice.",
  };
}

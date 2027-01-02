// Auto-pricing for quote-first team orders: roster rows x the public price
// list. Jersey price follows the order's jersey style; rush uses billable piece-count tiers.

import { isReversibleBasketball } from "@/lib/design-jersey";
import { PRACTICE_JERSEY_CENTS } from "@/lib/pricing";
import { itemKeyForSizeField, itemLabel } from "@/lib/order-items";
import { rushFeeCentsForPieces } from "@/lib/rush-pricing";

// Per-item retail prices in cents (mirrors src/lib/pricing.ts).
const ITEM_PRICES: Record<string, number> = {
  jersey: 2800, // crew default; V-neck and premium cuts are overridden below
  hockey_jersey: 5500, // ice-hockey sweater; ~2.3x the $24 designer cost
  flag_football_jersey: 2800, // sleeveless compression game shirt
  practice_jersey: PRACTICE_JERSEY_CENTS,
  polo: 3500,
  polo_pin_dot: 3500,
  knickers: 4000,
  long_pants: 4000,
  shorts: 2500,
  hoodie: 4000, // heavyweight
  lightweight_hoodie: 3500,
  pullover: 4000, // 1/4-zip
  jacket: 5000, // custom warm-up jacket
  socks: 1500,
  belt: 1500,
  cheer_uniform: 12000, // simple sublimated cheer set
  cheer_uniform_rhinestone: 17500, // rhinestone / all-star cheer set
  fitted_hat: 3000,
  snapback_hat: 3000, // leveled with fitted - one hat price
  performance_hat: 3800, // premium water-resistant performance cap
  beanie: 4000, // custom knit beanie, special-ordered from Cap America (estimate; adjust to real cost)
};

// White-label upgrade (remove every Slugger mark): priced PER PIECE
// because the value is lost advertising, which scales with quantity - with a
// per-order floor so small runs still pay meaningfully.
export const WHITE_LABEL_PER_PIECE_CENTS = 250;
export const WHITE_LABEL_MIN_CENTS = 5000;

/** The white-label fee for an order of N billable pieces. */
export function whiteLabelFeeCents(pieces: number): number {
  return Math.max(WHITE_LABEL_MIN_CENTS, pieces * WHITE_LABEL_PER_PIECE_CENTS);
}

// One-time hat digitizing charge: converting the design into an embroidery
// file. Charged once on the FIRST order that includes hats; reorders of the
// same design never pay it again (embroideryFeeWaived).
export const EMBROIDERY_FEE_CENTS = 2000;
const HAT_KEYS = ["fitted_hat", "snapback_hat", "performance_hat"];

// Ocala league-family price for standard crew/V-neck jerseys.
export const LOCAL_JERSEY_CENTS = 2500;

// Approx shipping weight per item, ounces. The order's items are known, so the
// package weight - and thus shipping - is deterministic from the roster.
export const ITEM_WEIGHT_OZ: Record<string, number> = {
  jersey: 11,
  hockey_jersey: 14,
  flag_football_jersey: 8,
  practice_jersey: 10,
  polo: 10,
  polo_pin_dot: 10,
  knickers: 14,
  long_pants: 16,
  shorts: 10,
  hoodie: 24,
  lightweight_hoodie: 16,
  pullover: 20,
  jacket: 20,
  socks: 3,
  belt: 4, // Estimated packed baseball belt.
  cheer_uniform: 14, // shell + skirt
  cheer_uniform_rhinestone: 14,
  fitted_hat: 5,
  snapback_hat: 5,
  performance_hat: 5,
  beanie: 4,
};

/** Per-parcel weights (oz) for an order's roster. Hats ship in their OWN box
 *  (a structured hat can't be packed with folded apparel without crushing),
 *  so a mixed order is two parcels - and two shipping charges. Each non-empty
 *  parcel gets ~8oz packaging. */
export function estimateOrderParcelsOz(
  roster: { size?: string | null; sizes?: Record<string, string> | null; quantity?: number | null }[],
): { apparelOz: number; hatOz: number } {
  let apparel = 0;
  let hat = 0;
  for (const r of roster) {
    const qty = Math.max(1, r.quantity ?? 1);
    const sized = Object.entries(r.sizes ?? {}).filter(([, v]) => (v ?? "").trim());
    if (sized.length) {
      const itemKeys = new Set(sized.map(([key]) => itemKeyForSizeField(key)));
      for (const key of itemKeys) {
        const oz = (ITEM_WEIGHT_OZ[key] ?? 12) * qty;
        if (HAT_KEYS.includes(key)) hat += oz;
        else apparel += oz;
      }
    } else if ((r.size ?? "").trim()) {
      apparel += ITEM_WEIGHT_OZ.jersey * qty;
    }
  }
  return { apparelOz: apparel > 0 ? apparel + 8 : 0, hatOz: hat > 0 ? hat + 8 : 0 };
}

/** Total estimated shipping weight (oz) across all parcels. */
export function estimateOrderWeightOz(
  roster: { size?: string | null; sizes?: Record<string, string> | null; quantity?: number | null }[],
): number {
  const { apparelOz, hatOz } = estimateOrderParcelsOz(roster);
  return apparelOz + hatOz;
}

// The jersey styles a team order can use, in the order shown in the form. The
// price follows the style via jerseyPriceCents (bowling $42, zip $40, full
// $35, two $32, V-neck $30, crew $28; crew/V-neck are $25 with local pricing).
export const JERSEY_STYLES = [
  "Standard Crew Neck", "V-Neck", "Bowling Shirt (Camp Collar)", "Full Button", "Two Button", "Quarter-Zip",
  "Football (Regular Fit)", "Football (Over Pads)",
] as const;

export function jerseyPriceCents(jerseyStyle?: string | null, localPricing?: boolean | null, material?: string | null): number {
  const s = (jerseyStyle ?? "").trim().toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ");
  if (s === "football (regular fit)") return 3500;
  if (s === "football (over pads)") return 4500;
  // A reversible basketball uniform is advertised at $85 with shorts. Roster
  // rows size each piece separately, so the jersey carries $60 and the shorts
  // line supplies the remaining $25.
  if (isReversibleBasketball(jerseyStyle) || (material ?? "").toLowerCase() === "reversible") return 6000;
  // Bowling shirts are cut in pricier microfiber: camp-collar bowling shirts
  // and microfiber full-button bowling shirts are both $42.
  const microfiber = (material ?? "").toLowerCase() === "microfiber";
  if (s.includes("bowl")) return 4200;
  if (s.includes("full") && microfiber) return 4200;
  if (s.includes("zip")) return 4000;
  if (s.includes("full")) return 3500;
  if (s.includes("two")) return 3200;
  if (/v[\s-]?neck/.test(s)) return localPricing ? LOCAL_JERSEY_CENTS : 3000;
  return localPricing ? LOCAL_JERSEY_CENTS : 2800; // crew / unspecified
}

/** Retail price for one piece of an order item ("jersey" follows the order's
 *  jersey style + material). Returns 0 for unknown keys. */
export function itemPriceCents(key: string, jerseyStyle?: string | null, localPricing?: boolean | null, material?: string | null, orderItems?: readonly string[] | null): number {
  if (key === "jersey") return jerseyPriceCents(jerseyStyle, localPricing, material);
  // The flag football kit pairs a $28 stretch top with matching $28 shorts.
  // Leave ordinary shorts at their standalone rate.
  if (key === "shorts" && orderItems?.includes("flag_football_jersey")) return ITEM_PRICES.flag_football_jersey;
  return ITEM_PRICES[key] ?? 0;
}

export type QuoteLine = { label: string; quantity: number; unitPriceCents: number; totalCents: number };

export type TeamOrderQuote = {
  lines: QuoteLine[];
  pieces: number;
  rushFeeCents: number;
  priorityFeeCents: number;
  totalCents: number;
};

export type RosterRow = {
  size?: string | null;
  sizes?: Record<string, string> | null;
  quantity?: number | null;
  /** "coach" | "self" | "addon". Paid add-on rows were bought through their
   *  own Stripe checkout, so quotes/invoices must never price them again. */
  filledBy?: string | null;
};

export type TeamPricingOrder = {
  jerseyStyle?: string | null;
  jerseyMaterial?: string | null;
  items?: string[] | null;
  rushShipping?: boolean | null;
  /** Staff-owned fee exception. Null uses normal pricing; zero is a waiver. */
  rushFeeOverrideCents?: number | null;
  priorityFeeCents?: number | null;
  localPricing?: boolean | null;
  /** Owner-negotiated per-jersey price for this order - wins over all defaults. */
  customJerseyCents?: number | null;
  /** Set when this design's one-time embroidery fee was already paid on a
   *  previous order (auto-detected at invoicing, or staff toggle). */
  embroideryFeeWaived?: boolean | null;
  /** Paid white-label upgrade: adds a per-piece fee and drops all Slugger branding. */
  whiteLabel?: boolean | null;
};

/** The public quote deliberately excludes internal product keys and diagnostics. */
export function computeTeamOrderQuote(order: TeamPricingOrder, roster: RosterRow[]): TeamOrderQuote {
  return computeTeamOrderPricing(order, roster).quote;
}

/** Price and review exactly the same billable rows. Keep the matched item key
 * alongside each merchandise line instead of inferring it from a display label. */
export function computeTeamOrderPricing(order: TeamPricingOrder, roster: RosterRow[]) {
  // Exclude already-paid add-on pieces: they joined the roster via their own
  // paid checkout. Without this, the quote-drift warning tells staff to
  // "update" the locked quote to a total that double-bills the add-ons.
  const billable = roster.filter((r) => r.filledBy !== "addon");
  const orderItems = order.items?.length ? order.items : ["jersey"];
  const allowedItems = new Set(orderItems);
  const counts = new Map<string, number>();
  const unmatched = new Set<string>();
  for (const row of billable) {
    const qty = Math.max(1, row.quantity ?? 1);
    const sized = Object.entries(row.sizes ?? {}).filter(([, v]) => (v ?? "").trim());
    for (const [field] of sized) {
      const key = itemKeyForSizeField(field);
      if (!allowedItems.has(key)) unmatched.add(key);
    }
    const matching = new Set(
      sized.map(([key]) => itemKeyForSizeField(key)).filter((key) => allowedItems.has(key)),
    );
    if (matching.size) {
      for (const key of matching) counts.set(key, (counts.get(key) ?? 0) + qty);
    } else if (sized.length && orderItems.length === 1) {
      // Legacy safety net: if an order's product was corrected after its
      // roster was entered (for example jersey -> rhinestone cheer set), its
      // single active item is the pricing source of truth—not the stale key.
      const key = orderItems[0];
      counts.set(key, (counts.get(key) ?? 0) + qty);
    } else if ((row.size ?? "").trim()) {
      const key = allowedItems.has("jersey") ? "jersey" : orderItems.length === 1 ? orderItems[0] : null;
      if (key) counts.set(key, (counts.get(key) ?? 0) + qty);
      else unmatched.add("legacy size");
    } else {
      unmatched.add("missing size");
    }
  }

  const lines: QuoteLine[] = [];
  const products: (QuoteLine & { key: string })[] = [];
  let pieces = 0;
  // Stable order: jersey first, then the rest alphabetically.
  const keys = Array.from(counts.keys()).sort((a, b) => (a === "jersey" ? -1 : b === "jersey" ? 1 : a.localeCompare(b)));
  for (const key of keys) {
    const quantity = counts.get(key)!;
    const unit =
      key === "jersey"
        ? order.customJerseyCents || jerseyPriceCents(order.jerseyStyle, order.localPricing, order.jerseyMaterial)
        : itemPriceCents(key, order.jerseyStyle, order.localPricing, order.jerseyMaterial, orderItems);
    if (!unit) {
      unmatched.add(key);
      continue;
    }
    const label =
      key === "jersey" && order.jerseyStyle ? `${order.jerseyStyle} Jersey` : itemLabel(key);
    const line = { label, quantity, unitPriceCents: unit, totalCents: unit * quantity };
    lines.push(line);
    products.push({ key, ...line });
    pieces += quantity;
  }

  // Hats in the order -> one-time embroidery digitizing fee, unless this
  // design already paid it on an earlier order. Added as a labeled line so
  // every invoice/estimate/email explains itself.
  if (!order.embroideryFeeWaived && HAT_KEYS.some((k) => counts.has(k))) {
    lines.push({
      label: "Embroidery Setup Fee (one-time, first hat order only)",
      quantity: 1,
      unitPriceCents: EMBROIDERY_FEE_CENTS,
      totalCents: EMBROIDERY_FEE_CENTS,
    });
  }

  // One line across all designs. Keep its identity for checkout explanations
  // so the amount never needs to be added a second time at payment.
  let brandingLine: QuoteLine | undefined;
  if (order.whiteLabel && pieces > 0) {
    const fee = whiteLabelFeeCents(pieces);
    const atFloor = fee === WHITE_LABEL_MIN_CENTS && pieces * WHITE_LABEL_PER_PIECE_CENTS < WHITE_LABEL_MIN_CENTS;
    brandingLine = atFloor
      ? { label: `White-label - remove all Slugger branding (${pieces} pc, minimum)`, quantity: 1, unitPriceCents: fee, totalCents: fee }
      : { label: "White-label - remove all Slugger branding", quantity: pieces, unitPriceCents: WHITE_LABEL_PER_PIECE_CENTS, totalCents: fee };
    lines.push(brandingLine);
  }

  const override = order.rushFeeOverrideCents;
  const hasValidRushFeeOverride = typeof override === "number"
    && Number.isSafeInteger(override) && override >= 0;
  const rushFeeCents = order.rushShipping && pieces > 0
    ? hasValidRushFeeOverride ? override : rushFeeCentsForPieces(pieces)
    : 0;
  const priorityFeeCents = pieces > 0 ? Math.max(0, order.priorityFeeCents ?? 0) : 0;
  const totalCents = lines.reduce((s, l) => s + l.totalCents, 0) + rushFeeCents + priorityFeeCents;
  return { quote: { lines, pieces, rushFeeCents, priorityFeeCents, totalCents }, products, brandingLine, unmatched: [...unmatched].sort() };
}

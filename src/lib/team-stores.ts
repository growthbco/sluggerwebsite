// Per-person team stores: a private link where each player/parent buys their
// own gear at list prices via Stripe. Created from an approved design request.
// Item prices are snapshotted onto the store so pricing edits never change a
// live store.

import { PRACTICE_JERSEY_CENTS } from "@/lib/pricing";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { teams, orders } from "@/db/schema";
import { APPAREL_SIZES, BASKETBALL_SIZES, KNICKER_SIZES, LONG_PANTS_SIZES, SOCK_SIZES } from "@/lib/order-items";

export type StoreItem = {
  key: string;
  label: string;
  priceCents: number;
  sizes: string[];
  nameNumber?: boolean;
  /** Optional "number on the back" upcharge (hats): price in cents. */
  numberAddOnCents?: number;
  /** Approx shipping weight in ounces; drives the weight-based ship fee. */
  weightOz: number;
  /** Optional product photo for the card. */
  image?: string;
  /** Optional approved colorways buyers pick between. */
  designs?: { label: string; image: string }[];
};

// Everything a store can offer. The owner picks a subset per team when the
// store is created. Prices mirror src/lib/pricing.ts at snapshot time.
export const STORE_ITEM_PRESETS: StoreItem[] = [
  { key: "round_neck_jersey", label: "Round-Neck Jersey", priceCents: 2800, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 10 },
  { key: "v_neck_jersey", label: "V-Neck Jersey", priceCents: 3000, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 10 },
  { key: "long_sleeve_shirt", label: "Long-Sleeve Shirt", priceCents: 3200, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 12 },
  { key: "two_button_jersey", label: "Two-Button Jersey", priceCents: 3200, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 11 },
  { key: "full_button_jersey", label: "Full-Button Jersey", priceCents: 3500, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 12 },
  { key: "quarter_zip_jersey", label: "Quarter-Zip Jersey", priceCents: 4000, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 13 },
  { key: "reversible_basketball", label: "Reversible Basketball Uniform", priceCents: 8500, sizes: BASKETBALL_SIZES, nameNumber: true, weightOz: 16 },
  { key: "practice_jersey", label: "Performance Jersey", priceCents: PRACTICE_JERSEY_CENTS, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 10 },
  { key: "polo", label: "Custom Polo - Dri-Fit", priceCents: 3500, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 10 },
  { key: "polo_pin_dot", label: "Custom Polo - Pin-Dot", priceCents: 3500, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 10 },
  { key: "hoodie", label: "Heavyweight Hoodie", priceCents: 4000, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 24 },
  { key: "lightweight_hoodie", label: "Lightweight Hoodie", priceCents: 3500, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 16 },
  { key: "pullover", label: "1/4-Zip Pullover", priceCents: 4000, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 20 },
  { key: "jacket", label: "Custom Jacket", priceCents: 5000, sizes: APPAREL_SIZES, nameNumber: true, weightOz: 20 },
  { key: "baseball_pants", label: "Baseball / Softball Pants", priceCents: 4000, sizes: LONG_PANTS_SIZES, weightOz: 16 },
  { key: "microfiber_pants", label: "Lightweight Microfiber Pants", priceCents: 4000, sizes: APPAREL_SIZES, weightOz: 12 },
  { key: "knickers", label: "Knickers", priceCents: 4000, sizes: KNICKER_SIZES, weightOz: 14 },
  { key: "shorts", label: "Shorts", priceCents: 2500, sizes: APPAREL_SIZES, weightOz: 10 },
  { key: "socks", label: "Custom Socks", priceCents: 1500, sizes: SOCK_SIZES, weightOz: 3 },
  // Flexfit i8503 size range.
  { key: "fitted_hat", label: "Fitted Hat", priceCents: 3000, sizes: ["XS", "S/M", "L/XL", "XXL"], weightOz: 5, numberAddOnCents: 500 },
  { key: "snapback_hat", label: "Base Snapback Hat", priceCents: 3000, sizes: ["One Size"], weightOz: 5, numberAddOnCents: 500 },
  { key: "performance_hat", label: "Performance Cap", priceCents: 3800, sizes: ["One Size"], weightOz: 5, numberAddOnCents: 500 },
];

// Shipping margin: customers are charged carrier cost + 25% (covers
// packaging/handling with profit). Applies to the weight formula below and,
// later, to live Shippo rates.
export const SHIPPING_MARGIN = 0.25;

/** Estimated carrier cost: $7 covers the first 3 lb, then $1 per lb. */
export function shippingCostCentsFor(totalOz: number): number {
  const lbs = Math.max(1, Math.ceil(totalOz / 16));
  return 700 + Math.max(0, lbs - 3) * 100;
}

// What the customer is charged: cost + margin, rounded up to a clean quarter.
// Local pickup in Ocala stays free (offered as a checkout option).
export function shippingCentsFor(totalOz: number): number {
  const cost = shippingCostCentsFor(totalOz);
  return Math.ceil((cost * (1 + SHIPPING_MARGIN)) / 25) * 25;
}

const token = () => randomUUID().replace(/-/g, "");

function slugify(name: string) {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

/** Create (and open) a team store from an approved design request. */
export async function createTeamStore(input: {
  name: string;
  sport?: string | null;
  contactEmail?: string | null;
  approvedDesignUrl?: string | null;
  /** Optional: standalone stores (repeat customers, hat-only orders) have no
   *  design request in the system. */
  designRequestId?: string;
  itemKeys: string[];
  /** Ocala league-family team: round-neck jerseys snapshot at $25. */
  localPricing?: boolean;
  /** Tax-exempt org: store buyers pay no sales tax. */
  taxExempt?: boolean;
}) {
  const db = getDb();

  // One store per design: reuse if it already exists.
  if (input.designRequestId) {
    const [existing] = await db
      .select()
      .from(teams)
      .where(eq(teams.designRequestId, input.designRequestId))
      .limit(1);
    if (existing) return existing;
  }

  const items = STORE_ITEM_PRESETS.filter((p) => input.itemKeys.includes(p.key)).map((p) =>
    input.localPricing && ["round_neck_jersey", "v_neck_jersey"].includes(p.key) ? { ...p, priceCents: 2500 } : p,
  );
  const base = slugify(input.name) || "team";
  const [row] = await db
    .insert(teams)
    .values({
      // Suffix keeps slugs unique without a lookup loop.
      slug: `${base}-${token().slice(0, 6)}`,
      name: input.name.trim(),
      sport: input.sport ?? undefined,
      contactEmail: input.contactEmail ?? undefined,
      storeActive: true,
      taxExempt: input.taxExempt ?? false,
      storeToken: token(),
      approvedDesignUrl: input.approvedDesignUrl ?? undefined,
      designRequestId: input.designRequestId,
      storeItems: items,
    })
    .returning();
  return row;
}

/** Sell price after the store's fundraising % markup (rounded to the cent). */
export function applyFundraise(baseCents: number, pct?: number | null): number {
  if (!pct || pct <= 0) return baseCents;
  return Math.round(baseCents * (1 + pct / 100));
}

/** The fundraising portion of one item's price (what the team earns on it). */
export function fundraisePortionCents(baseCents: number, pct?: number | null): number {
  return applyFundraise(baseCents, pct) - baseCents;
}

/** Total the store has raised for its team so far (sum of the fundraise portion
 *  across all its paid orders). */
export async function teamRaisedCents(teamId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${orders.fundraiseCents}), 0)` })
    .from(orders)
    .where(eq(orders.teamId, teamId));
  return Number(row?.total ?? 0);
}

/** Set a store's fundraising percentage (0-100), keyed by its team id. */
export async function setFundraisePercent(teamId: string, percent: number): Promise<void> {
  const db = getDb();
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  await db.update(teams).set({ fundraisePercent: pct }).where(eq(teams.id, teamId));
}

export async function getByStoreToken(tkn: string) {
  const db = getDb();
  const [row] = await db.select().from(teams).where(eq(teams.storeToken, tkn)).limit(1);
  return row ?? null;
}

// Upgrade only the former stock pants scale on read. Stores can have their
// own size lists, and their other saved terms and paid orders stay untouched.
function currentPantsSizes(item: StoreItem): StoreItem {
  const sizes = item.key === "knickers" ? KNICKER_SIZES
    : item.key === "baseball_pants" || item.key === "long_pants" ? LONG_PANTS_SIZES : null;
  if (!sizes || !Array.isArray(item.sizes) || item.sizes.length !== APPAREL_SIZES.length ||
      !APPAREL_SIZES.every((size, index) => item.sizes[index] === size)) return item;
  return { ...item, sizes: [...sizes] };
}

/** Resolve a store by its private token OR its friendly slug - custom URLs
 *  like /store/rookies share fine; storeActive still gates purchases. */
export async function getStoreByHandle(handle: string) {
  const row = await getByStoreToken(handle) ??
    (await getDb().select().from(teams).where(eq(teams.slug, handle.toLowerCase())).limit(1))[0];
  return row?.storeItems ? { ...row, storeItems: row.storeItems.map(currentPantsSizes) } : row ?? null;
}

export function sanitizeSlug(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

/** Staff customization: friendly URL, team color, logo. */
export async function updateStoreAppearance(
  id: string,
  patch: { slug?: string; primaryColor?: string | null; logoUrl?: string | null },
): Promise<{ ok: true } | { ok: false; reason: "slug_taken" }> {
  const db = getDb();
  try {
    await db
      .update(teams)
      .set({
        ...(patch.slug ? { slug: patch.slug } : {}),
        ...(patch.primaryColor !== undefined ? { primaryColor: patch.primaryColor } : {}),
        ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
      })
      .where(eq(teams.id, id));
    return { ok: true };
  } catch (e) {
    // Unique index on slug: another team already claimed it.
    if (String(e).includes("teams_slug_idx") || String(e).toLowerCase().includes("duplicate")) {
      return { ok: false, reason: "slug_taken" };
    }
    throw e;
  }
}

export async function getStoreByDesignRequestId(designRequestId: string) {
  const db = getDb();
  const [row] = await db.select().from(teams).where(eq(teams.designRequestId, designRequestId)).limit(1);
  return row ?? null;
}

export async function setStoreActive(id: string, active: boolean) {
  const db = getDb();
  await db.update(teams).set({ storeActive: active }).where(eq(teams.id, id));
}

// Replace the colorway list (and optional default image) of one store item.
// Lets staff add/rename/remove the design photos parents pick from, so a new
// colorway (e.g. a second Halloween jersey) goes live without a code change.
export async function updateStoreItemDesigns(
  teamId: string,
  itemKey: string,
  designs: { label: string; image: string }[],
  itemImage?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  const [row] = await db.select({ storeItems: teams.storeItems }).from(teams).where(eq(teams.id, teamId)).limit(1);
  if (!row) return { ok: false, error: "Store not found" };
  const items = row.storeItems ?? [];
  const idx = items.findIndex((i) => i.key === itemKey);
  if (idx === -1) return { ok: false, error: "Item not found in this store" };
  const next = items.map((it, i) =>
    i === idx
      ? { ...it, designs: designs.length ? designs : undefined, ...(itemImage !== undefined ? { image: itemImage || undefined } : {}) }
      : it,
  );
  await db.update(teams).set({ storeItems: next }).where(eq(teams.id, teamId));
  return { ok: true };
}

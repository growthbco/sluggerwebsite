import { ITEM_TYPES } from "@/lib/order-items";
import { itemPriceCents, jerseyPriceCents } from "@/lib/team-order-pricing";

export type CustomInvoiceLineInput = {
  name?: string;
  description?: string;
  quantity?: number;
  unitPriceCents?: number;
};

// Keep the editor and send route on the same limits. Only these four fields
// can reach the invoice, item library, email, or checkout. The source index
// lets the editor match costs correctly even with an empty row in the middle.
export function customInvoiceRows(input: readonly CustomInvoiceLineInput[]) {
  return input.map((raw, index) => ({
    index,
    line: {
      name: (raw.name ?? "").trim().slice(0, 120),
      description: (raw.description ?? "").trim().slice(0, 500) || undefined,
      quantity: Math.max(1, Math.min(999, Math.round(Number(raw.quantity) || 1))),
      unitPriceCents: Math.round(Number(raw.unitPriceCents) || 0),
    },
  })).filter(({ line }) => line.name && line.unitPriceCents > 0).slice(0, 20);
}

export function customInvoiceCredit(subtotal: number, banked: number) {
  return Math.max(0, Math.min(banked, subtotal - 100));
}

const normalize = (name: string) => name.trim().toLowerCase().replace(/[-_()/\s]+/g, " ").trim();
const catalog = new Map(ITEM_TYPES.filter(({ key }) => key !== "jersey").map(({ key, label }) => [normalize(label), key]));

// Only recognize unambiguous item names. A free-form deposit, service, or
// bundle mentioning a polo is not a single polo. Never infer a cut from sport.
export function customInvoiceListPrice(name: string): number | null {
  const label = normalize(name);
  const key = catalog.get(label);
  if (key) return itemPriceCents(key) || null;
  const item = label.replace(/^custom /, "");
  if (/^(?:(?:dri fit|dry fit|pin dot) )?polos?(?: shirt)?$/.test(item)) return itemPriceCents("polo");
  if (/^(?:spandex )?flag football (?:spandex )?(?:game shirt|shirt|jersey|top|shorts)$/.test(item)) {
    // The published flag football kit prices both spandex pieces at $28.
    return itemPriceCents("flag_football_jersey");
  }
  if (/^(?:bowling|microfiber) full button (?:shirt|jersey)$|^full button (?:bowling|microfiber) (?:shirt|jersey)$|^bowling shirt (?:camp collar|full button)$/.test(item)) {
    return jerseyPriceCents("Full Button", false, "microfiber");
  }
  if (/^(?:standard )?(?:crew ?neck|round neck|v ?neck|two button|full button|quarter zip|1 4 zip) (?:shirt|jersey)$/.test(item)) {
    return jerseyPriceCents(item);
  }
  return null;
}

// A blank/invalid cost must never behave like a known $0 cost.
export function parseVendorCost(value: string): number | null {
  const input = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) return null;
  const cents = Math.round(Number(input) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function reviewCustomInvoice(rows: ReturnType<typeof customInvoiceRows>, costs: string[], creditCents: number) {
  let netCents = -creditCents;
  let knownCostCents = 0;
  let missing = 0;
  const checks = rows.map(({ index, line }) => {
    const { quantity, unitPriceCents } = line;
    const listCents = customInvoiceListPrice(line.name);
    const cost = parseVendorCost(costs[index] ?? "");
    netCents += quantity * unitPriceCents;
    if (cost == null) missing++;
    else knownCostCents += quantity * cost;
    return {
      index,
      name: line.name,
      listCents,
      belowListCents: Math.max(0, (listCents ?? 0) - unitPriceCents) * quantity,
      lossCents: Math.max(0, (cost ?? 0) - unitPriceCents) * quantity,
    };
  });
  const marginCents = missing || !rows.length ? null : netCents - knownCostCents;
  return {
    checks, missing, netCents, knownCostCents, marginCents,
    marginPct: marginCents != null && netCents > 0 ? (marginCents / netCents) * 100 : null,
    minimumLossCents: Math.max(0, knownCostCents - netCents),
  };
}

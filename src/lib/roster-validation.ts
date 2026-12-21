import { approvedDesignsNeedPlayerChoice, missingCheerSizeLabels, sizeFieldsForItems } from "./order-items";

type Row = {
  sizes?: Record<string, string> | null;
  size?: string | null;
  design?: string | null;
  quantity?: number | null;
};

/** Customer writes must use the same size list and proof labels as the picker.
 * A legacy lone size is valid for older single-garment rosters. */
export function rosterRowIssue(
  row: Row,
  items: string[],
  sport: string | null | undefined,
  designs: readonly { label: string }[],
): string | null {
  if (row.quantity != null && (!Number.isSafeInteger(row.quantity) || row.quantity < 1)) return "Use whole quantities of at least one.";
  if (row.sizes != null && (typeof row.sizes !== "object" || Array.isArray(row.sizes))) return "Choose a size.";
  const sizes = Object.entries(row.sizes ?? {}).filter(([, size]) => size !== "" && size != null);
  if (!sizes.length && !(typeof row.size === "string" && row.size.trim())) return "Choose a size.";
  const fields = sizeFieldsForItems(items, sport);
  for (const [key, size] of sizes) {
    if (!fields.some(field => field.key === key && field.sizes.includes(size))) return "Check the item and size.";
  }
  if (missingCheerSizeLabels(items, row.sizes).length) return "Every cheer uniform needs a top size and skirt size.";
  if (approvedDesignsNeedPlayerChoice(designs, items) && !designs.some(d => d.label === row.design)) {
    return "Choose one of the approved designs.";
  }
  return null;
}

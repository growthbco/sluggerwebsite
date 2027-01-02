import { isReversibleBasketball } from "./design-jersey";
import { approvedDesignsNeedPlayerChoice, missingCheerSizeLabels, pantsCut, sizeFieldsForItems, sizesFor } from "./order-items";

type Row = {
  sizes?: Record<string, string> | null;
  size?: string | null;
  design?: string | null;
  quantity?: number | null;
};

/** Copied rosters and staff corrections also need the current cut's size list.
 * Only check fields being changed. A historical jersey size never stands for pants. */
export function pantsRosterIssue(row: Row, items: string[]): string | null {
  for (const [key, size] of Object.entries(row.sizes ?? {})) {
    const cut = pantsCut(key);
    if (!cut || size === "" || size == null) continue;
    if (!items.includes(key)) return "Select the matching pants style or clear the size for that item.";
    if (!sizesFor(cut).includes(size)) {
      return cut === "knickers" ? "Choose a current knicker size from Youth XXS through Adult 2X-Large."
        : "Choose a current long pants size from Youth XXS through Adult 5X-Large.";
    }
  }
  if (row.size && !Object.values(row.sizes ?? {}).some(Boolean) && items.some(pantsCut) && !items.includes("jersey")) {
    return "Select a size for the specific pants style.";
  }
  return null;
}

/** A complete uniform has two independently sized pieces. Extra gear and
 * already paid add-ons do not count as a new set. */
export function reversibleSizeIssue(row: Row, style?: string | null): string | null {
  if (!isReversibleBasketball(style)) return null;
  const jersey = Boolean(row.sizes?.jersey);
  const shorts = Boolean(row.sizes?.shorts);
  const legacy = row.size && !Object.values(row.sizes ?? {}).some(Boolean);
  return jersey !== shorts || legacy ? "Choose both jersey and shorts sizes for each reversible set." : null;
}

/** Customer writes must use the same size list and proof labels as the picker.
 * A legacy lone size is valid for older single-garment rosters. */
export function rosterRowIssue(
  row: Row,
  items: string[],
  sport: string | null | undefined,
  designs: readonly { label: string }[],
  jerseyStyle?: string | null,
): string | null {
  if (row.quantity != null && (!Number.isSafeInteger(row.quantity) || row.quantity < 1)) return "Use whole quantities of at least one.";
  if (row.sizes != null && (typeof row.sizes !== "object" || Array.isArray(row.sizes))) return "Choose a size.";
  const sizes = Object.entries(row.sizes ?? {}).filter(([, size]) => size !== "" && size != null);
  if (!sizes.length && !(typeof row.size === "string" && row.size.trim())) return "Choose a size.";
  const setIssue = reversibleSizeIssue(row, jerseyStyle);
  if (setIssue) return setIssue;
  const pantsIssue = pantsRosterIssue(row, items);
  if (pantsIssue) return pantsIssue;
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

// Explicit proof-only projects. These values never describe a billable item.
// Selection is saved against the reviewed URLs. Staff prepare the actual
// order separately once cuts, fabric, quantities and pricing are known.
export const MIXED_JERSEYS = "Mixed jerseys (full-button and V-neck)";
export const STORE_ARTWORK = "parent-store-artwork";

type Brief = {
  jerseyStyle?: string | null;
  source?: string | null;
  productTypes?: string[] | null;
};

export function artworkReviewMode(brief: Brief): "mixed" | "store" | null {
  if (brief.productTypes?.length !== 1) return null;
  if (brief.jerseyStyle === MIXED_JERSEYS && brief.productTypes[0] === "Jersey / Shirt") return "mixed";
  if (brief.source === STORE_ARTWORK && brief.productTypes[0] === "Hat") return "store";
  return null;
}

export function validArtworkSelection(mode: "mixed" | "store", urls: string[], labels?: Record<string, string> | null) {
  if (mode === "store") return urls.length === 1;
  return urls.length > 0 && urls.every(url => {
    const label = labels?.[url] ?? "";
    return /\bfull[ -]button\b/i.test(label) !== /\bv[ -]neck\b/i.test(label);
  });
}

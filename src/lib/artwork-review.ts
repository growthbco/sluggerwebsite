// Explicit proof-only projects. These values never describe a billable item.
// Selection is saved against the reviewed URLs. Staff prepare the actual
// order separately once cuts, fabric, quantities and pricing are known.
export const MIXED_JERSEYS = "Mixed jerseys (full-button and V-neck)";
export const STORE_ARTWORK = "parent-store-artwork";
export const JERSEY_CAP_ARTWORK = "Full-button (jersey and cap artwork only)";
export type ArtworkReviewMode = "mixed" | "store" | "jersey-caps";

type Brief = {
  jerseyStyle?: string | null;
  source?: string | null;
  productTypes?: string[] | null;
};

export function artworkReviewMode(brief: Brief): ArtworkReviewMode | null {
  // Only a staff-designated artwork review may defer pricing. Ordinary
  // full-button and fitted cap orders still go straight to the team roster.
  if (brief.jerseyStyle === JERSEY_CAP_ARTWORK && brief.productTypes?.length === 2 &&
      brief.productTypes.includes("Jersey / Shirt") && brief.productTypes.includes("Fitted Hat")) {
    return "jersey-caps";
  }
  if (brief.productTypes?.length !== 1) return null;
  if (brief.jerseyStyle === MIXED_JERSEYS && brief.productTypes[0] === "Jersey / Shirt") return "mixed";
  if (brief.source === STORE_ARTWORK && brief.productTypes[0] === "Hat") return "store";
  return null;
}

export function jerseyCapKind(label = ""): "jersey" | "cap" | null {
  const jersey = /\bjerseys?\b/i.test(label);
  const cap = /\b(?:caps?|hats?)\b/i.test(label);
  if (jersey === cap) return null;
  if (jersey) return /\bfull[ -]button\b/i.test(label) && !/\bv[ -]neck\b/i.test(label) ? "jersey" : null;
  return /\bembroidered\b/i.test(label) !== /\bsublimated\b/i.test(label) ? "cap" : null;
}

export function validArtworkSelection(mode: ArtworkReviewMode, urls: string[], labels?: Record<string, string> | null) {
  if (mode === "store") return urls.length === 1;
  if (mode === "jersey-caps") {
    const kinds = urls.map(url => jerseyCapKind(labels?.[url]));
    return !kinds.includes(null) && kinds.includes("jersey") && kinds.filter(kind => kind === "cap").length <= 1;
  }
  return urls.length > 0 && urls.every(url => {
    const label = labels?.[url] ?? "";
    return /\bfull[ -]button\b/i.test(label) !== /\bv[ -]neck\b/i.test(label);
  });
}

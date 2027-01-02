// The set is an explicit choice. A basketball team can also buy a regular
// single-layer jersey and shorts, so sport, artwork and item names aren't enough.
export const REVERSIBLE_BASKETBALL_STYLE = "Reversible basketball V-neck";

export function isReversibleBasketball(style?: string | null): boolean {
  return typeof style === "string" && style.trim().toLowerCase() === REVERSIBLE_BASKETBALL_STYLE.toLowerCase();
}

/** Only these approved cuts fix the billable item. Other designs keep the
 * existing choice of garment and fabric when the coach sets up a roster. */
export function approvedJerseyKey(style?: string | null) {
  if (isReversibleBasketball(style)) return "jersey";
  switch (style?.trim().toLowerCase()) {
    case "hockey jersey": return "hockey_jersey";
    case "flag football jersey": return "flag_football_jersey";
    case "football (regular fit)":
    case "football (over pads)": return "jersey";
    default: return null;
  }
}

/** Reject stale forms before writing a roster or changing an existing job.
 * Dedicated jerseys have no separate style picker. Extra items are allowed. */
export function approvedJerseyIssue(
  approvedStyle: string | null | undefined,
  submitted: { items?: string[]; jerseyStyle?: string; jerseyMaterial?: string },
): string | null {
  const expected = approvedJerseyKey(approvedStyle);
  if (!expected) return null;
  const jerseyKeys = ["jersey", "flag_football_jersey", "hockey_jersey", "practice_jersey"];
  const items = Array.isArray(submitted.items) ? submitted.items : [];
  const style = typeof submitted.jerseyStyle === "string" ? submitted.jerseyStyle.trim().toLowerCase() : null;
  const wrongStyle = (expected === "jersey" || submitted.jerseyStyle != null) && style !== approvedStyle?.trim().toLowerCase();
  if (isReversibleBasketball(approvedStyle) && (!items.includes("shorts") ||
      (submitted.jerseyMaterial != null && submitted.jerseyMaterial !== "reversible"))) {
    return "Reopen the approved reversible uniform to include the matching shorts and correct jersey.";
  }
  if (wrongStyle || !items.includes(expected) || items.some(item => item !== expected && jerseyKeys.includes(item))) {
    return "The jersey selection differs from your approved design. Reopen the order from your approval link to use the correct fit.";
  }
  return null;
}

/** Only these approved cuts fix the billable item. Other designs keep the
 * existing choice of garment and fabric when the coach sets up a roster. */
export function approvedJerseyKey(style?: string | null) {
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
  submitted: { items?: string[]; jerseyStyle?: string },
): string | null {
  const expected = approvedJerseyKey(approvedStyle);
  if (!expected) return null;
  const jerseyKeys = ["jersey", "flag_football_jersey", "hockey_jersey", "practice_jersey"];
  const items = Array.isArray(submitted.items) ? submitted.items : [];
  const style = typeof submitted.jerseyStyle === "string" ? submitted.jerseyStyle.trim().toLowerCase() : null;
  const wrongStyle = (expected === "jersey" || submitted.jerseyStyle != null) && style !== approvedStyle?.trim().toLowerCase();
  if (wrongStyle || !items.includes(expected) || items.some(item => item !== expected && jerseyKeys.includes(item))) {
    return "The jersey selection differs from your approved design. Reopen the order from your approval link to use the correct fit.";
  }
  return null;
}

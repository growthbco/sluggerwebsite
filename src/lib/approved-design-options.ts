/**
 * Roster rows carry a display label, so that label must be identical on every
 * screen and production handoff. Resolve the full set in approval order before
 * filtering for a particular player or product.
 */
export function approvedDesignOptions(
  urls: readonly string[],
  labels?: Record<string, string> | null,
  skus?: Record<string, string> | null,
) {
  const used = new Set<string>();
  return [...new Set(urls)].map((image, index) => {
    const base = labels?.[image]?.trim().slice(0, 60) || `Design ${index + 1}`;
    let label = base;
    let n = 2;
    while (used.has(label.toLowerCase())) label = `${base.slice(0, 52)} (${n++})`;
    used.add(label.toLowerCase());
    return { label, image, sku: skus?.[image] ?? null };
  });
}

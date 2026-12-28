import { readStudioProof, type StudioProof } from "./slugger-proof";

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

/** Use the swatches on the exact approved files. Revisions in progress and
 * other proofs in the same review must never change an order's colors. */
export function approvedDesignColors(
  design: {
    colors?: string | null;
    colorHexes?: string[] | null;
    aiDesignState?: { sentProofs?: Record<string, StudioProof> } | null;
  },
  approved: readonly { image: string; label: string }[],
): string | null {
  const sent = design.aiDesignState?.sentProofs;
  const palettes = approved.map(({ image }) => readStudioProof(sent?.[image])?.spec.colors.join(", "));
  if (!palettes.some(Boolean)) {
    return [design.colors?.trim(), (design.colorHexes ?? []).join(", ")].filter(Boolean).join(" · ") || null;
  }
  if (approved.length === 1) return palettes[0] ?? null;
  // The original brief is not specific to any one of several approved items.
  return approved.map(({ label }, i) => `${label} — ${palettes[i] ?? "See approved artwork"}`).join(" · ");
}

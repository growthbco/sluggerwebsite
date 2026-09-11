/** Shared customer/production vocabulary. Null is an older order whose
 * placement was recorded in the proof, not in a structured field. Never
 * infer its placement from its sport or rewrite the approved artwork. */
export type NamePlacement = "none" | "front" | "back";

export type NamePlacementOrder = {
  requiresNames?: boolean | null;
  namePlacement?: NamePlacement | string | null;
};

export function isNamePlacement(value: unknown): value is NamePlacement {
  return value === "none" || value === "front" || value === "back";
}

export function resolveNamePlacement(order: NamePlacementOrder): NamePlacement | null {
  if (order.requiresNames === false) return "none";
  return isNamePlacement(order.namePlacement) ? order.namePlacement : null;
}

/** Defaults are applied only when creating a new order, never on read. */
export function defaultNamePlacement(sport: string | null | undefined, requiresNames = true): NamePlacement {
  if (!requiresNames) return "none";
  return /bowling/i.test(sport ?? "") ? "front" : "back";
}

export function namePlacementLabel(order: NamePlacementOrder): string {
  switch (resolveNamePlacement(order)) {
    case "none": return "No names";
    case "front": return "Front";
    case "back": return "Back";
    default: return "Follow approved proof (existing order)";
  }
}

export function namePlacementInstructions(order: NamePlacementOrder): string {
  const placement = resolveNamePlacement(order);
  if (placement === "none") {
    return "No player names or nicknames are to be printed. Any roster names are for identification only; keep the approved team logos and artwork.";
  }
  if (placement === "front" || placement === "back") {
    return `Print each supplied name or nickname on the ${placement}. A blank name stays blank. The exact position, font, and color must match the approved proof; confirm any conflict before printing.`;
  }
  return "Name placement was not recorded separately for this existing order. Follow the approved proof; do not assume front or back. A blank name stays blank.";
}

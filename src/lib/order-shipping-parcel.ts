export const boxSides = ["length", "width", "height"] as const;
export type BoxDimensions = Record<(typeof boxSides)[number], number>;

// Keep the existing weight-based boxes for invoice estimates and labels
// without measured dimensions. Only a specific label quote can override it.
export function defaultBoxDimensions(weightOz: number): BoxDimensions {
  return weightOz <= 160
    ? { length: 16, width: 12, height: 8 }
    : { length: 18, width: 16, height: 12 };
}

export function isBoxDimensions(value: unknown): value is BoxDimensions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return boxSides.every((key) => {
    const side = (value as Record<string, unknown>)[key];
    return typeof side === "number" && side >= 0.1 && side <= 96;
  });
}

/** Included revision rounds for new and existing requests without a staff override. */
export const MAX_REVISIONS = 10;

export function getDesignRevisionLimit(override?: number | null): number {
  return typeof override === "number" && Number.isSafeInteger(override) && override >= 0
    ? override
    : MAX_REVISIONS;
}

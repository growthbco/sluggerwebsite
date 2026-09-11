import { itemLabel } from "@/lib/order-items";

type Row = {
  id: string; playerName?: string | null; playerNumber?: string | null;
  size?: string | null; sizes?: Record<string, string> | null;
  design?: string | null; notes?: string | null; quantity?: number | null;
};
type Change = { rowId: string; patch: Omit<Partial<Row>, "id"> & { replaceSizes?: boolean } };
const display = (value: unknown) => value == null || value === "" ? "(blank)" : String(value).replace(/\r?\n/g, " ↵ ");
const safe = (value: unknown) => display(value).replace(/([\\`*_~|<>])/g, "\\$1").replace(/@/g, "@\u200b");

/** Group changes by the piece being made, retaining complete old/new values.
 * No summaries of summaries and no character slicing of production data. */
export function buildRosterChangeReport(roster: readonly Row[], updates: readonly Change[]): string[] {
  const rows = new Map(roster.map((row) => [row.id, row]));
  const groups = new Map<string, string[]>();
  for (const { rowId, patch } of updates) {
    const before = rows.get(rowId);
    if (!before) throw new Error("A requested roster row does not belong to this order.");
    const who = `${safe(before.playerName || "NO NAME")}${before.playerNumber ? ` #${safe(before.playerNumber)}` : ""} · Design: ${safe(before.design)}`;
    const add = (piece: string, oldValue: unknown, newValue: unknown) => {
      if ((oldValue ?? "") === (newValue ?? "")) return;
      const lines = groups.get(piece) ?? [];
      lines.push(`• ${who}\n  ${safe(oldValue)} → ${safe(newValue)}`);
      groups.set(piece, lines);
    };
    const keys = new Set(Object.keys(patch.sizes ?? {}));
    if (patch.replaceSizes && patch.sizes) for (const key of Object.keys(before.sizes ?? {})) keys.add(key);
    for (const key of keys) {
      const value = patch.sizes?.[key];
      add(itemLabel(key), before.sizes?.[key] ?? (key === "jersey" ? before.size : null), value);
    }
    // Match updateRosterRow: structured jersey sizes take precedence, null
    // patches retain the current value, and quantities are at least one.
    if (!keys.has("jersey") && before.sizes?.jersey == null) {
      const nextLegacySize = patch.replaceSizes ? null : patch.size ?? before.size;
      add("Jersey", before.size, nextLegacySize);
    }
    if (patch.playerName != null) add("Printed names / roster names", before.playerName, patch.playerName);
    if (patch.playerNumber != null) add("Numbers", before.playerNumber, patch.playerNumber);
    if (patch.design != null) add("Design assignments", before.design, patch.design);
    if (patch.notes != null) add("Production notes", before.notes, patch.notes);
    if (patch.quantity != null) add("Piece quantities", before.quantity ?? 1, Math.max(1, patch.quantity));
  }
  return [...groups].map(([piece, lines]) => `**${piece}**\n${lines.join("\n")}`);
}

export function rosterReportPreview(sections: readonly string[], budget = 2600): string {
  let preview = "";
  for (const section of sections) {
    if (preview.length + section.length + (preview ? 2 : 0) > budget) break;
    preview += `${preview ? "\n\n" : ""}${section}`;
  }
  return preview || "This batch is too large to show in full here. Open the attached complete change report before updating the print file.";
}

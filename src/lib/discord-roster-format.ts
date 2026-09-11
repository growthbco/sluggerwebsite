import { namePlacementInstructions, namePlacementLabel, resolveNamePlacement, type NamePlacementOrder } from "@/lib/name-placement";
import { formatSize, itemLabel, notDesignerMade, sizeFieldsForItems, sizeValueForField } from "@/lib/order-items";

export type DiscordRosterRow = {
  name?: string;
  number?: string;
  size?: string;
  sizes?: Record<string, string>;
  design?: string;
  notes?: string;
  quantity?: number;
};

export type DiscordRosterOrder = NamePlacementOrder & {
  items?: string[];
  sport?: string;
  roster: DiscordRosterRow[];
};

export type DiscordField = { name: string; value: string; inline?: boolean };
export type DiscordEmbed = {
  title: string;
  description?: string;
  fields?: DiscordField[];
  color?: number;
  timestamp?: string;
  image?: { url: string };
};

const GOLD = 0xb8a36c;

/** Keep every code point, including whitespace, without cutting surrogate pairs. */
export function splitDiscordText(text: string, limit: number): string[] {
  if (limit < 2) throw new Error("Discord text chunks need at least two characters");
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let end = limit;
    const last = rest.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end--;
    chunks.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  if (rest || !chunks.length) chunks.push(rest);
  return chunks;
}

/** One embed per post keeps Discord's combined 6,000-character limit explicit.
 * Oversized values continue in labeled fields instead of silently disappearing. */
export function discordEmbedPages(input: DiscordEmbed): DiscordEmbed[] {
  const title = splitDiscordText(input.title, 256)[0];
  const pages: DiscordEmbed[] = [];
  let page: DiscordEmbed = { title, color: input.color ?? GOLD, timestamp: input.timestamp };
  let length = title.length;
  const next = () => {
    pages.push(page);
    page = { title, color: input.color ?? GOLD, timestamp: input.timestamp };
    length = title.length;
  };
  for (const [index, description] of splitDiscordText(input.description ?? "", 4096).entries()) {
    if (!description) continue;
    if (index) next();
    page.description = description;
    length += description.length;
  }
  for (const field of input.fields ?? []) {
    const values = splitDiscordText(field.value || "-", 1024);
    for (const [index, value] of values.entries()) {
      const suffix = values.length > 1 ? ` (${index + 1}/${values.length})` : "";
      const name = splitDiscordText(field.name, 256 - suffix.length)[0] + suffix;
      if ((page.fields?.length ?? 0) >= 25 || length + name.length + value.length > 6000) next();
      (page.fields ??= []).push({ name, value, inline: values.length === 1 && field.inline });
      length += name.length + value.length;
    }
  }
  if (input.image) page.image = input.image;
  pages.push(page);
  return pages;
}

type PieceRow = { rowNumber: number; text: string; quantity: number; size: string };
export type DiscordRosterSection = {
  key: string;
  label: string;
  total: number;
  sizes: Array<{ size: string; quantity: number }>;
  rows: PieceRow[];
};

function quantityOf(row: DiscordRosterRow): number {
  return Number.isFinite(row.quantity) ? Math.max(1, Math.trunc(row.quantity!)) : 1;
}

function rosterRowText(row: DiscordRosterRow, rowNumber: number, size: string, order: NamePlacementOrder): string {
  const name = resolveNamePlacement(order) === "none" ? "NO NAME (do not print)" : row.name?.trim() || "[blank — do not print]";
  const number = row.number?.trim() ? `#${row.number}` : "[blank — do not print]";
  return `Row ${rowNumber} · Name: ${name} · Number: ${number} · Size: ${size || "MISSING — confirm before printing"} · Quantity: ×${quantityOf(row)}`
    + (row.design ? `\nDesign: ${row.design}` : "")
    + (row.notes ? `\nNotes: ${row.notes}` : "");
}

/** Only a selected size creates a piece. Blank cells are not extra garments.
 * Unknown/legacy size keys and unsized rows remain visible for staff review. */
export function designerRosterSections(order: DiscordRosterOrder): { sections: DiscordRosterSection[]; separatelyHandled: string[] } {
  const items = [...new Set(order.items?.length ? order.items : ["jersey"])];
  const fields = sizeFieldsForItems(items, order.sport);
  for (const key of new Set(order.roster.flatMap((row) => Object.keys(row.sizes ?? {})))) {
    if (!fields.some((field) => field.key === key || field.itemKey === key)) {
      fields.push({ key, itemKey: key, label: itemLabel(key), sizes: [] });
    }
  }
  const sectionMap = new Map<string, DiscordRosterSection>();
  const separatelyHandled = new Set(items.filter(notDesignerMade).map(itemLabel));
  const add = (key: string, label: string, row: DiscordRosterRow, rowNumber: number, size: string) => {
    const section = sectionMap.get(key) ?? { key, label, total: 0, sizes: [], rows: [] };
    const quantity = quantityOf(row);
    section.total += quantity;
    const count = section.sizes.find((entry) => entry.size === size);
    if (count) count.quantity += quantity;
    else section.sizes.push({ size, quantity });
    section.rows.push({ rowNumber, quantity, size, text: rosterRowText(row, rowNumber, size, order) });
    sectionMap.set(key, section);
  };
  order.roster.forEach((row, index) => {
    let selected = false;
    const hasExplicitSizes = Object.values(row.sizes ?? {}).some((entry) => entry?.trim());
    for (const field of fields) {
      let value = sizeValueForField(field, row.sizes, hasExplicitSizes ? undefined : row.size);
      if (!value && items.length === 1 && field.itemKey === items[0] && !hasExplicitSizes) {
        value = row.size ?? "";
      }
      if (!value.trim()) continue;
      selected = true;
      if (notDesignerMade(field.itemKey)) separatelyHandled.add(itemLabel(field.itemKey));
      else add(field.key, field.label, row, index + 1, formatSize(value));
    }
    if (!selected && (row.name || row.number || row.design || row.notes || row.size)) {
      add("unassigned", "Unassigned piece — missing or unrecognized size", row, index + 1, "");
    }
  });
  return { sections: [...sectionMap.values()], separatelyHandled: [...separatelyHandled] };
}

export function rosterHandlingField(separatelyHandled: string[]): DiscordField | null {
  return separatelyHandled.length
    ? { name: "Handled separately", value: `${separatelyHandled.join(", ")}: handled separately by the shop or supplier; excluded from the designer's roster and print file.`, inline: false }
    : null;
}

/** Ordinary rows stay together. A very long row is explicitly labeled as
 * parts of ONE row, so a partial note/name is never mistaken for a new piece. */
function rowPages(rows: PieceRow[]): string[] {
  const blocks = rows.flatMap((row) => {
    if (row.text.length <= 3900) return [row.text];
    const parts = splitDiscordText(row.text, 3700);
    return parts.map((part, index) => `⚠️ Row ${row.rowNumber}, part ${index + 1}/${parts.length} — read every part together.\n${part}`);
  });
  const pages: string[] = [];
  let page = "";
  for (const block of blocks) {
    if (page && page.length + 2 + block.length > 4096) {
      pages.push(page);
      page = "";
    }
    page += (page ? "\n\n" : "") + block;
  }
  if (page) pages.push(page);
  return pages;
}

export function designerRosterEmbeds(order: DiscordRosterOrder): DiscordEmbed[] {
  const { sections } = designerRosterSections(order);
  return sections.flatMap((section) => {
    const pages = rowPages(section.rows);
    return [
      ...discordEmbedPages({
        title: `📦 ${section.label} — piece totals`,
        fields: [
          { name: "Piece", value: section.label },
          { name: "Quantity", value: `${section.total} pieces across ${section.rows.length} roster rows`, inline: true },
          { name: "Size totals", value: section.sizes.map(({ size, quantity }) => `${size || "MISSING SIZE"}: ${quantity}`).join("\n") },
          { name: "Name placement", value: `${namePlacementLabel(order)}\n${namePlacementInstructions(order)}` },
        ],
      }),
      ...pages.map((description, index) => ({
        title: splitDiscordText(`📋 ${section.label} roster — ${index + 1}/${pages.length}`, 256)[0],
        description,
        color: GOLD,
      })),
    ];
  });
}

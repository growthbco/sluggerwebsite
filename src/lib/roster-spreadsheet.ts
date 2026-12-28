import { pantsCut } from "./order-items";
import { strFromU8, unzipSync } from "fflate";
import type { ImportedRow, ImportItemDef } from "@/components/roster-import";

const maxBytes = 5 * 1024 * 1024;
const problem = "Use an Excel .xlsx workbook with one roster sheet, or save that sheet as CSV.";

// Read data only. Never evaluate formulas, load external links or extract files to disk.
function workbook(data: Uint8Array): string[][] {
  let budget = 12 * 1024 * 1024;
  const files = unzipSync(data, { filter(entry) {
    if (!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(entry.name)) return false;
    budget -= entry.originalSize;
    if (budget < 0) throw new Error("Workbook is too large. Save the roster sheet as CSV.");
    return true;
  } });
  const sheets = Object.keys(files).filter((key) => key.startsWith("xl/worksheets/"));
  if (sheets.length !== 1) throw new Error(problem);
  function xml(key: string) {
    const source = strFromU8(files[key]);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error(problem);
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error(problem);
    return doc;
  }
  const tags = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS("*", name));
  const content = (e: Element) => tags(e, "t").map((t) => t.textContent).join("");
  const strings = files["xl/sharedStrings.xml"] ? tags(xml("xl/sharedStrings.xml"), "si").map(content) : [];
  const rows: string[][] = [];
  let length = 0;
  let previous = 0;
  for (const row of tags(xml(sheets[0]), "row")) {
    const values: string[] = [];
    for (const c of tags(row, "c")) {
      const type = c.getAttribute("t");
      const raw = tags(c, "v")[0]?.textContent ?? "";
      if (type === "e" || (!raw && tags(c, "f").length)) throw new Error("Resolve formula errors and save a copy as values first.");
      const value = type === "inlineStr" ? content(c) : type === "s" ? strings[Number(raw)] : raw;
      if (value == null) throw new Error(problem);
      if (!value.trim()) continue;
      const col = c.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
      const index = col ? [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : values.length;
      length += value.length;
      if (index > 255 || length > maxBytes) throw new Error(problem);
      values[index] = value.trim();
    }
    if (values.length) {
      const n = Number(row.getAttribute("r"));
      if (previous && n > previous + 1) rows.push([]);
      previous = n;
      rows.push(values);
    }
  }
  return rows;
}

function delimited(text: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? "\n";
    if (ch === '"' && (quoted || !value)) {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (ch === delimiter || ch === "\n" || ch === "\r")) {
      row.push(value.trim());
      if (row.length > 256 || rows.length > 230) throw new Error("Use a roster of up to 200 players per upload.");
      value = "";
      if (ch !== delimiter) {
        if (row.some(Boolean) || rows.at(-1)?.length) rows.push(row.some(Boolean) ? row : []);
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row = [];
      }
    } else value += ch;
  }
  if (quoted) throw new Error("Check for an unclosed quote in your CSV file.");
  return rows;
}

const clean = (v: string) => v.toLowerCase().replace(/#/g, "number").replace(/[^a-z0-9]/g, "");
function sizeCode(v: string) {
  return clean(v).replace(/^adult/, "").replace(/^a(?=[xsml\d])/, "").replace(/^youth/, "y")
    .replace("extra", "x").replace("small", "s").replace("medium", "m").replace("large", "l")
    .replace(/x{2,5}(?=l$)/, (xs) => xs.length + "x");
}

const isPants = (key: string) => pantsCut(key) !== null;
function pantsHeading(key: string) {
  if (/^baseballsoftballpants?(size)?$/.test(key)) return "long_pants";
  const label = key.replace(/size$/, "").replace(/^(?:baseball|softball)/, "");
  if (/^pants?$/.test(label)) return "pants";
  if (/^knickers?(pants?)?$/.test(label)) return "knickers";
  if (/^(longpants?(openbottom)?|openbottom(pants?)?)$/.test(label)) return "long_pants";
}

// Require the complete clothing-size pair from the youth chart. A bare S, M,
// L or XL remains adult, and a conflicting label stays in the review grid.
const pantsYouthCodes = new Map([
  ["xxs(3t-4t)", "yxxs"], ["xs(4-5)", "yxs"], ["s(6-8)", "ys"],
  ["m(10-12)", "ym"], ["l(14-16)", "yl"], ["xl(18-20)", "yxl"],
]);
function importedSize(def: ImportItemDef, value: string) {
  let code = sizeCode(value);
  if (isPants(def.key)) {
    const label = value.toLowerCase().replace(/\s+/g, "").replace(/–/g, "-").replace(/^(?:youth|y)/, "");
    const shortLabel = label.replace("small", "s").replace("medium", "m").replace("x-large", "xl").replace("large", "l");
    code = pantsYouthCodes.get(shortLabel) ?? (code === "y2xs" ? "yxxs" : code);
  }
  return def.sizes.find((s) => sizeCode(s) === code) ?? value;
}

export type RosterSheet = { rows: ImportedRow[]; coaches: ImportedRow[]; warnings: string[] };

export async function spreadsheetRows(file: File, defs: ImportItemDef[]): Promise<RosterSheet> {
  if (file.size > maxBytes) throw new Error("Use a spreadsheet under 5 MB.");
  const rows = /\.xlsx$/i.test(file.name)
    ? workbook(new Uint8Array(await file.arrayBuffer()))
    : delimited(await file.text(), /\.tsv$/i.test(file.name) ? "\t" : ",");
  const name = /^(?:player|athlete|fullname|playername|name|nameonback|nameonjersey|jerseyname|lastname|first(last)?name|playersname|backname)$/;
  const number = /^(?:uniform|player|jersey|shirt)?(?:no|num|number)$/;
  const quantity = /^(qty|quantity|count|pieces|units|amount|jerseyqty|jerseyquantity)$/;
  const pants = defs.filter((d) => isPants(d.key));
  function pantsColumn(def: ImportItemDef, headings: string[]) {
    const matches = headings.flatMap((heading, i) => {
      const explicitStorePants = pants.some(p => p.key === "baseball_pants") && /^baseballpants?(size)?$/.test(heading);
      const cut = explicitStorePants ? "long_pants" : pantsHeading(heading);
      if (cut === "pants" && pants.length > 1) {
        throw new Error("Label each pants column Long Pants or Knickers so we can match the right cut.");
      }
      if (cut && cut !== "pants" && !pants.some((d) => pantsCut(d.key) === cut)) {
        throw new Error(`This sheet includes ${cut === "knickers" ? "knickers" : "long pants"}. Check the selected items and column labels.`);
      }
      const generic = defs.length === 1 && /^(size|uniformsize|playersize|adultyouthsize)$/.test(heading);
      return cut === pantsCut(def.key) || cut === "pants" || generic ? [i] : [];
    });
    if (matches.length > 1) throw new Error(`Multiple size columns for ${def.label}. Keep one per cut.`);
    return matches[0] ?? -1;
  }
  const header = rows.slice(0, 25).findIndex((r) => r.some((v) => name.test(clean(v)) || number.test(clean(v)) || quantity.test(clean(v)))
    && r.some((v) => /size/.test(clean(v)) || number.test(clean(v)) || (pants.length && pantsHeading(clean(v)))));
  if (header < 0) throw new Error("Add a header row with Name, Number and Size, then try again.");
  const keys = Array.from(rows[header], (v) => clean(v ?? ""));
  const find = (re: RegExp) => keys.findIndex((v) => re.test(v));
  const full = find(/^(?:nameonback|nameonjersey|jerseyname|backname)$/);
  const person = full >= 0 ? full : find(name);
  const num = find(number);
  const note = find(/^(notes?|comments?)$/);
  function uniqueColumn(names: string[], field: string) {
    const matches = names.flatMap((v, i) => quantity.test(v) ? [i] : []);
    if (matches.length > 1) throw new Error(`More than one ${field} column. Keep one quantity per row.`);
    return matches[0] ?? -1;
  }
  const qty = uniqueColumn(keys, "quantity");
  const design = find(/^(design|colou?r|colorway|jerseycolor)$/);
  const warnings: string[] = [];
  const hatCount = defs.filter((d) => d.key.endsWith("_hat")).length;
  if (hatCount !== 1 && keys.some((k) => /^(hat|cap)(size)?$/.test(k))) {
    warnings.push("Hat sizes are separate from this roster. Confirm hats with Slugger before ordering.");
  }
  const columns = defs.map((def) => {
    if (isPants(def.key)) return pantsColumn(def, keys);
    const labels = [clean(def.key), clean(def.label)];
    if (def.key.endsWith("_hat") && hatCount === 1) labels.push("hat", "cap");
    if (def.key.endsWith("__top")) labels.push("top");
    if (def.key.endsWith("__bottom")) labels.push("skirt");
    const generic = defs.length === 1 || /^(jersey|hockey_jersey|flag_football_jersey)$/.test(def.key);
    const matches = keys.flatMap((key, i) => {
      if (i === num) return [];
      const exact = labels.includes(key) || (key.endsWith("size") && labels.includes(key.slice(0, -4)));
      return exact || (generic && /^(size|jerseysize|shirtsize|uniformsize|playersize|tshirtsize|adultyouthsize)$/.test(key)) ? [i] : [];
    });
    if (matches.length > 1) throw new Error(`Multiple size columns for ${def.label}. Use one size column and a separate row for each design.`);
    return matches[0] ?? -1;
  });
  const mapped = columns.filter(i => i >= 0);
  if (new Set(mapped).size !== mapped.length) throw new Error("Use a separate, clearly labeled size column for each item.");
  if (columns.every((n) => n < 0)) throw new Error("Label your size column Size or use the item name, such as Jersey Size.");
  const result: ImportedRow[] = [];
  const coaches: ImportedRow[] = [];
  let coachColumns: number[] | undefined;
  let coachName = -1;
  let coachQuantity = -1;
  let repeated = false;
  function append(target: ImportedRow[], row: ImportedRow, raw?: string) {
    const count = raw ? Number(raw) : 1;
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("Use positive whole numbers in the quantity column. A blank quantity counts as one.");
    if (count > 200 - target.length) throw new Error("Quantities exceed 200 rows. Split the roster into smaller files.");
    if (count > 1) repeated = true;
    for (let i = 0; i < count; i++) target.push({ ...row, sizes: { ...row.sizes } });
  }
  let gap = false;
  for (const row of rows.slice(header + 1)) {
    if (!row.some(Boolean)) { gap = true; continue; }
    const coach = row.findIndex((value) => /^(coach|coaches|staff)$/.test(clean(value ?? "")));
    const headings = Array.from(row, (value) => clean(value ?? "").replace(/size$/, ""));
    if (coach >= 0 && (headings.includes("jersey") || (pants.length && headings.some(pantsHeading)))) {
      coachName = coach;
      coachQuantity = uniqueColumn(headings, "coach quantity");
      coachColumns = defs.map((def) => {
        if (isPants(def.key)) return pantsColumn(def, headings);
        if (def.key.endsWith("_hat") && hatCount === 1) return headings.findIndex((k) => /^(hat|cap)$/.test(k));
        if (/jersey$/.test(def.key)) return headings.indexOf("jersey");
        return headings.indexOf(clean(def.key));
      });
      gap = false;
      continue;
    }
    if ((gap && coachColumns) || (coachColumns && !row[coachName])) {
      warnings.push("There are additional entries after the coaches section. Review those separately before submitting.");
      break;
    }
    gap = false;
    const sizes: Record<string, string> = {};
    defs.forEach((def, i) => {
      const value = row[(coachColumns ?? columns)[i]];
      if (value) sizes[def.key] = importedSize(def, value);
    });
    if (coachColumns) {
      append(coaches, { name: row[coachName], number: "", sizes, notes: "Coach" }, row[coachQuantity]);
      continue;
    }
    const player = full < 0 && keys.includes("firstname") && keys.includes("lastname")
      ? [row[keys.indexOf("firstname")], row[keys.indexOf("lastname")]].filter(Boolean).join(" ")
      : row[person] ?? "";
    if (!player && !row[num] && !row[qty] && !Object.keys(sizes).length) continue;
    append(result, { name: player, number: row[num]?.replace(/^#/, "") ?? "", sizes, notes: row[note], design: row[design] }, row[qty]);
  }
  if (!result.length || result.length > 200) throw new Error("Use between 1 and 200 roster rows per file.");
  if (repeated) warnings.push("Quantities have been expanded into individual rows. Each copy includes all items and personalization from its original row.");
  return { rows: result, coaches, warnings };
}

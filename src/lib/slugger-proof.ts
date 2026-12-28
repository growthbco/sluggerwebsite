import { colorName, PRODUCTS } from "./product-mockups";

/** Display data only. Never use a decorated proof to replace the production master. */
export type ProofSpec = {
  team: string;
  sport: string;
  item: string;
  option: number;
  revision: number;
  colors: string[];
  colorNames?: string[];
  /** Original swatch paired with each target, independent of display order. */
  sourceColors?: string[];
};

export type StudioProof = { sourceUrl: string; spec: ProofSpec; masterUrl?: string };
export const MAX_PROOF_COLORS = 6;

export function validProofColors(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
    .slice(0, MAX_PROOF_COLORS).map(c => c.toUpperCase());
}

export function proofNumber(n: unknown) {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 999 ? n : 1;
}

export function proofItem(product: string, style?: string): string {
  const label = PRODUCTS.find(p => p.id === product)?.label ?? "Team gear";
  const cut = (style || "").trim().replace(/^Standard /i, "");
  if (!cut || /^standard$/i.test(cut)) return label;
  if (product === "hat") return /hat|cap/i.test(cut) ? cut : cut + " Hat";
  if (product === "jersey") return /jersey/i.test(cut) ? cut : cut + " Jersey";
  return cut.toLowerCase().includes(label.toLowerCase()) ? cut : label + " · " + cut;
}

export function formatNumber(n: number) {
  return String(proofNumber(n)).padStart(2, "0");
}

export const standardSwatches: Record<string, string> = {
  "#111111": "Black", "#FFFFFF": "White", "#BFC2C7": "Silver", "#50555C": "Graphite",
  "#112443": "Navy", "#194FC4": "Royal", "#83C8EC": "Sky blue", "#008380": "Teal",
  "#8AE1C2": "Mint", "#126A39": "Green", "#D4AF37": "Gold", "#FFCE19": "Yellow",
  "#FA6C21": "Orange", "#CD182A": "Red", "#7C1F35": "Maroon", "#713BA7": "Purple",
};

export function swatchName(hex: string) {
  const code = hex.toUpperCase();
  if (standardSwatches[code]) return standardSwatches[code];
  const name = colorName(code).split(" (")[0];
  if (name === "dark blue") return "Navy";
  if (name === "light green" && parseInt(code.slice(5),16) > 155) return "Mint";
  if (name === "yellow" && parseInt(code.slice(3,5),16) < 193) return "Gold";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function proofColorName(spec: ProofSpec, index: number) {
  return spec.colorNames?.[index]?.trim() || swatchName(spec.colors[index]);
}

export function readStudioProof(input: unknown): StudioProof | null {
  if (!input || typeof input !== "object") return null;
  const {sourceUrl, spec} = input as Partial<StudioProof>;
  if (!sourceUrl || typeof sourceUrl !== "string" || !spec || typeof spec !== "object") return null;
  if (![spec.team, spec.sport, spec.item].every(s => typeof s === "string" && s.trim() && s.length <= 100)) return null;
  const colors = validProofColors(spec.colors);
  if (!colors.length || colors.length !== spec.colors.length || proofNumber(spec.option) !== spec.option ||
      proofNumber(spec.revision) !== spec.revision) return null;
  const source = validProofColors(spec.sourceColors);
  if (spec.sourceColors !== undefined && (!Array.isArray(spec.sourceColors) ||
      source.length !== colors.length || source.length !== spec.sourceColors.length ||
      new Set(source).size !== source.length)) return null;
  const names = spec.colorNames;
  if (names !== undefined && (!Array.isArray(names) || names.length !== colors.length ||
      names.some(s => typeof s !== "string" || s.length > 20))) return null;
  return { sourceUrl, spec: { ...(source.length ? {sourceColors:source} : {}), ...(names ? { colorNames: names.map(n => n.trim()) } : {}), team: spec.team.trim(), sport: spec.sport.trim(), item: spec.item.trim(),
    colors, option: spec.option, revision: spec.revision} };
}

// Only the internal extraction jobs need the unframed source. Approval,
// notifications and roster thumbnails must continue to show the exact proof.
export function artworkForExtraction(studio: {
  versions?: { url:string; cleanUrl?:string }[];
  sentProofs?: Record<string,StudioProof>;
} | null | undefined, approvedUrl: string) {
  const saved = studio?.sentProofs?.[approvedUrl];
  const proof = readStudioProof(saved);
  if (!proof) return approvedUrl;
  // Only the server can attach this field. readStudioProof strips it on input.
  if (saved?.masterUrl) return saved.masterUrl;
  // The server validated this render at send time. Its watermarked version
  // still exists after the studio's rolling history drops the editable copy.
  const version = studio?.versions?.find(v => v.url === proof.sourceUrl);
  return version?.cleanUrl || proof.sourceUrl;
}

// A verified self-approval keeps its original ID and file for roster and
// production. Rebuild the same customer-facing guide when its link is reopened.
export function makerProofForStatus(request: {
  teamName:string;
  aiDesignState?: { versions?: import("../db/schema").AiStudioVersion[] } | null;
}, approved:readonly string[]) {
  const v = request.aiDesignState?.versions?.find(item => item.fromMaker && item.cleanUrl &&
    item.url && item.url !== item.cleanUrl && approved.includes(item.cleanUrl));
  if (!v?.cleanUrl) return null;
  return {
    index: approved.indexOf(v.cleanUrl), image: v.url,
    spec: {
      team: request.teamName, item: proofItem(v.product || "jersey", v.style),
      sport: v.proofSport || v.sport || "Team apparel", colors: validProofColors(v.colorHexes),
      option: proofNumber(v.option), revision: proofNumber(v.revision),
    },
  };
}

import { itemPriceCents } from "@/lib/team-order-pricing";

// Only public catalog choices may become product labels. No prices from URLs.
export const layerNames = { jacket: "Full-zip jacket", pullover: "Quarter-zip pullover" } as const;
export type LayerKey = keyof typeof layerNames;
export const layerKey = (raw: unknown): LayerKey | undefined =>
  raw === "pullover" || raw === "jacket" ? raw : undefined;

export function extrasFor(sport: string) {
  if (sport === "Baseball") return [
    { key: "pants", label: "Pants", title: "Baseball pants", cents: itemPriceCents("long_pants") },
    { key: "hat", label: "Hat", title: "Team hat", cents: itemPriceCents("snapback_hat") },
    { key: "socks", label: "Socks", title: "Team socks", cents: itemPriceCents("socks") },
    { key: "belt", label: "Team belt", title: "Team belt", cents: itemPriceCents("belt") },
  ];
  if (sport === "Flag Football") return [
    { key: "shorts", label: "Shorts", title: "Matching shorts",
      cents: itemPriceCents("shorts", null, false, null, ["flag_football_jersey", "shorts"]) },
  ];
  return [];
}

export function parseExtras(sport: string, input: unknown) {
  if (typeof input !== "string") return [];
  const keys = input.split(",");
  return extrasFor(sport).filter(item => keys.includes(item.key));
}

export function rosterCount(raw: unknown, minimum: number, unit: number) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return n >= minimum && Number.isSafeInteger(n * unit) ? n : undefined;
}

export function pieceRange(pieces: number) {
  return pieces < 1 ? "" : pieces < 6 ? "1-5" : pieces < 10 ? "6-9" : pieces < 15 ? "10-14" : pieces < 25 ? "15-24" : "25+";
}

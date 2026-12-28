import { cookies } from "next/headers";
import { designSource, PROFILE_VISIT_COOKIE } from "./business-profile";

// Pretty names for common referrer hosts / utm sources.
const KNOWN: [RegExp, string][] = [
  [/google/i, "Google"],
  [/instagram/i, "Instagram"],
  [/facebook|(^|\.)fb\./i, "Facebook"],
  [/tiktok/i, "TikTok"],
  [/(^|\.)t\.co$|twitter|(^|\.)x\.com$/i, "X (Twitter)"],
  [/bing/i, "Bing"],
  [/duckduckgo/i, "DuckDuckGo"],
  [/yahoo/i, "Yahoo"],
  [/youtube/i, "YouTube"],
  [/reddit/i, "Reddit"],
  [/nextdoor/i, "Nextdoor"],
];

function pretty(raw: string): string {
  for (const [re, name] of KNOWN) if (re.test(raw)) return name;
  return raw.replace(/^www\./, "");
}

/**
 * The visitor's first-touch source as one readable line, e.g.
 * "Google → /custom-softball-uniforms", "Instagram (ad)", "Direct".
 * Reads the slugger_attr cookie set by <AttributionCapture />.
 * Call only inside a request scope. Returns null when nothing was captured.
 */
export async function attributionFromCookie(): Promise<string | null> {
  try {
    const raw = (await cookies()).get("slugger_attr")?.value;
    if (!raw) return null;
    // Next can already have decoded the cookie. Decoding it twice loses
    // valid campaign labels that include a literal percent sign.
    const d = JSON.parse(raw.startsWith("{") ? raw : decodeURIComponent(raw)) as {
      r?: string; s?: string; m?: string; c?: string; g?: number; f?: number; l?: string;
    };
    if (!d?.l && !d?.s && !d?.r && !d?.g && !d?.f) return null;
    const base = d.s?.trim() || (d.g ? "Google" : d.f ? "Facebook/Instagram" : d.r?.trim() || "");
    const src = base ? pretty(base) : "Direct";
    // Ad-click markers and utm medium/campaign add useful nuance.
    const extras = [d.g ? "ad" : d.f ? "ad" : "", d.m?.trim() ?? "", d.c?.trim() ?? ""].filter(Boolean).join(" / ");
    // Private / functional landing pages (a portal magic link, a design status
    // or team-order manage link, a store, checkout) are never a real source and
    // must never surface their token. Drop the landing for those, even if an
    // older cookie captured one before we stopped recording them.
    const isPrivate = d.l ? /^\/(portal|design|team-order|store|admin|designer|invoice|checkout|r)\//.test(d.l) : false;
    const landing = d.l && !isPrivate ? ` → ${d.l === "/" ? "homepage" : d.l}` : "";
    return `${src}${extras ? ` (${extras})` : ""}${landing}`.slice(0, 200);
  } catch {
    return null;
  }
}

export async function designAttributionFromCookie(
  ai: boolean,
  labSource?: () => Promise<string | null>,
): Promise<string | null> {
  let first = await attributionFromCookie();
  if (!first && ai && labSource) {
    // Keep valid first touches (including Direct) intact. A tracking
    // failure must never cost a customer their submitted design.
    try { first = await labSource(); } catch { /* optional attribution */ }
  }
  try {
    const recent = (await cookies()).get(PROFILE_VISIT_COOKIE)?.value === "1";
    return designSource(first, recent, ai);
  } catch {
    return designSource(first, false, ai);
  }
}

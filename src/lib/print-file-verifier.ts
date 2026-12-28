/**
 * Print-file QA: read a jersey print-file image with OpenAI, extract every
 * jersey's {name, number, size}, and diff against the submitted roster so the
 * designer can catch typos / missing players / wrong sizes BEFORE printing.
 *
 * This replaces a slow customer-facing "please re-read every jersey on this
 * proof" step that historically caused costly reprints.
 */

import {
  generateOpenAiStructured,
  OPENAI_VISION_MODEL,
  type OpenAiInputPart,
} from "@/lib/openai-structured";
import type { NamePlacement } from "@/lib/name-placement";

export type VerifyPrintOptions = {
  /** Omitted keeps legacy store QA; null means an older order must follow its approved proof. */
  namePlacement?: NamePlacement | null;
};

export type RosterEntry = {
  name: string;
  number: string;
  size: string; // jersey size
};

export type Extracted = {
  name: string;
  number: string;
  size: string;
  frontNumber?: string;
  frontName?: string;
  backName?: string;
  frontPanelVisible?: boolean;
  backPanelVisible?: boolean;
};

export type Mismatch = {
  kind: "missing" | "extra" | "wrong_size" | "wrong_number" | "name_typo" | "wrong_name_placement" | "unexpected_name" | "unverified_name_placement";
  roster?: { name?: string; number?: string; size?: string };
  printed?: { name?: string; number?: string; size?: string };
  detail: string;
};

export type VerifyResult = {
  ok: boolean;
  summary: string;
  extracted: Extracted[];
  mismatches: Mismatch[];
  verifiedAt: string;
  model: string;
};

/** Loose normalizer: trim, uppercase, strip non-alphanum for fuzzy name match. */
function normName(s: string | undefined | null): string {
  return (s ?? "").toString().toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function normNumber(s: string | undefined | null): string {
  return (s ?? "").toString().replace(/[^0-9]/g, "");
}
/** Map jersey sizes onto a canonical form so equivalent spellings match
 *  ("2X" = "2XL" = "2X-Large" = "2XLarge", "Large" = "L", etc.). */
function normSize(s: string | undefined | null): string {
  let raw = (s ?? "").toString().toUpperCase().trim();
  // Print files label groups with a trailing count ("2XLARGE-2", "MEDIUM-4");
  // drop that count so only the size remains.
  raw = raw.replace(/[-\s]\d+$/, "");
  // Collapse separators so "2X-LARGE" / "2X LARGE" / "2XLARGE" all match.
  const t = raw.replace(/[^A-Z0-9]/g, "");
  const map: Record<string, string> = {
    YOUTHXXS: "YXXS", YOUTH2XS: "YXXS", Y2XS: "YXXS", YXXSMALL: "YXXS", YOUTHXXSMALL: "YXXS",
    YOUTHXS: "YXS", YXSMALL: "YXS", YOUTHXSMALL: "YXS",
    YOUTHSMALL: "YS", YSMALL: "YS", YS: "YS",
    YOUTHMEDIUM: "YM", YMEDIUM: "YM", YMED: "YM", YM: "YM",
    YOUTHLARGE: "YL", YLARGE: "YL", YL: "YL",
    YOUTHXLARGE: "YXL", YXLARGE: "YXL", YXL: "YXL",
    SMALL: "S", SM: "S", S: "S",
    MEDIUM: "M", MED: "M", MD: "M", M: "M",
    LARGE: "L", LG: "L", L: "L",
    XLARGE: "XL", XL: "XL", "1XL": "XL", "1XLARGE": "XL",
    XXLARGE: "2XL", XXL: "2XL", "2XLARGE": "2XL", "2XL": "2XL", "2X": "2XL",
    XXXLARGE: "3XL", XXXL: "3XL", "3XLARGE": "3XL", "3XL": "3XL", "3X": "3XL",
    "4XLARGE": "4XL", "4XL": "4XL", "4X": "4XL",
    "5XLARGE": "5XL", "5XL": "5XL", "5X": "5XL",
    "2T": "2T", "3T": "3T", "4T": "4T", "5T": "5T", "6T": "6T",
  };
  return map[t] ?? t;
}

/** Levenshtein distance for spotting near-miss name typos. */
function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const dp: number[] = Array(n + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

/** Exported for deterministic prompt-contract tests, without making a model call. */
export function buildPrintFileExtractionPrompt(options: VerifyPrintOptions = {}): string {
  const placement = options.namePlacement;
  const explicitPlacement = placement != null;
  return [
    "You are reading a jersey print-file layout (an image or a PDF page).",
    "The image shows jerseys grouped under size labels (e.g. 'SMALL-2', 'MEDIUM-4', 'LARGE-4', '6T-2', '3T-1', 'XLARGE-1', '2XLARGE-1').",
    explicitPlacement
      ? `The order's personal-name selection is ${placement === "none" ? "NO NAMES" : `${placement!.toUpperCase()} ONLY`}. Read the actual artwork independently; do NOT move, invent, or hide text to make it match this selection.`
      : "Each player jersey (the BACK) shows the player NAME (large, arched across the upper back) and usually their NUMBER (very large, centered below the name).",
    "",
    "CRITICAL - read each jersey carefully:",
    "- SOME jerseys have a NAME but NO number at all (common on bowling, rec, and adult-league teams). That is completely normal - do NOT invent a number, and do NOT read the team logo/monogram as a number. Return number as an empty string \"\" for those. A jersey with just a name is still a valid jersey to return.",
    "- A team LOGO, MONOGRAM, or WORDMARK (small initials/emblem such as 'GA', 'SA', a mascot, or a team name at the top collar or on the chest) is NOT part of the player's name. NEVER prepend or append it. If a jersey shows a monogram above the name, ignore the monogram and return only the actual player name.",
    "- The NUMBER belongs to the SAME jersey as the name directly above it. Do not borrow a number from an adjacent jersey. Two different jerseys may share the same number - that is fine, read each independently.",
    explicitPlacement
      ? "- Each player usually has TWO panels shown together: FRONT and BACK of the SAME jersey. Pair them into ONE jersey record. Independently read any personal name or nickname on EACH panel, including small front chest/pocket names. Do not assume that names are on the back. Do not borrow names/numbers from an adjacent jersey."
      : "- Each player usually has TWO panels shown together: the FRONT and the BACK of the same jersey. Read the BACK for the player name + large number, and pair it with its matching FRONT panel.",
    ...(explicitPlacement ? [
      "- A jersey with NO personal name and/or NO number is still a real jersey: return it, with empty text fields and its size. Count actual jerseys, not size-label headings; do not discard blank Extras or duplicate jerseys.",
      "- frontName and backName must report only the personal name actually printed on that panel, or an empty string if no personal name is printed. Ignore team/company names and logos. If the same personal name is printed on both panels, report it in BOTH fields.",
      "- Set frontPanelVisible/backPanelVisible true ONLY when that panel is visible, readable, and confidently identified as the correct side. If absent, occluded, ambiguous, or too blurry to establish whether a name is present, return false. Never assume an unseen panel is blank. If you cannot confidently pair front and back, do not mark both visible.",
    ] : []),
    "- SOME jerseys ALSO have a small player NUMBER on the FRONT (upper chest, usually beside the team logo). When the front panel of a jersey shows a chest number, read it independently and return it as frontNumber. It SHOULD equal that jersey's back number - we compare them, so read each on its own, don't just copy the back number. If the front has no number (only the team name/logo), return frontNumber as an empty string.",
    "- Read digits exactly as printed, including stylized fonts. If a digit is genuinely ambiguous, still give your single best reading.",
    "",
    "For every player jersey, return one object with:",
    explicitPlacement
      ? "  name        - the personal name on either panel (frontName if present, otherwise backName), uppercase, or empty; this is for identification only, not proof of correct placement"
      : "  name        - the player name only, uppercase, WITHOUT any logo/monogram text",
    ...(explicitPlacement ? [
      "  frontName / backName - independently read personal name or nickname on that specific panel, uppercase, or empty",
      "  frontPanelVisible / backPanelVisible - boolean, true only when the correct panel is visible and readable",
    ] : []),
    "  number      - the printed jersey BACK number (digits only)",
    "  frontNumber - the small chest number on the FRONT of the same jersey (digits only), or \"\" if the front has no number",
    "  size        - the size label of the group it belongs to. Use only: 2T, 3T, 4T, 5T, 6T, YS, YM, YL, S, M, L, XL, 2XL, 3XL.",
    "          (so 'SMALL' → 'S', 'MEDIUM' → 'M', 'LARGE' → 'L', 'XLARGE' → 'XL', '2XLARGE' → '2XL').",
    "",
    explicitPlacement
      ? 'Return ONLY valid JSON with shape: { "jerseys": [ { "name": "...", "number": "...", "frontNumber": "...", "size": "...", "frontName": "...", "backName": "...", "frontPanelVisible": true, "backPanelVisible": true }, ... ] }.'
      : "Return ONLY valid JSON with shape: { \"jerseys\": [ { \"name\": \"...\", \"number\": \"...\", \"frontNumber\": \"...\", \"size\": \"...\" }, ... ] }.",
    "No commentary, no markdown fences.",
  ].join("\n");
}

async function extractJerseysFromImage(imageUrl: string, options: VerifyPrintOptions): Promise<Extracted[]> {
  // OpenAI accepts PDFs as input files and images as data URLs.
  const imgRes = await fetch(imageUrl);
  if (!imgRes.ok) throw new Error(`Could not fetch print file (${imgRes.status})`);
  const mime = imgRes.headers.get("content-type") || "image/png";
  const buf = Buffer.from(await imgRes.arrayBuffer());
  const b64 = buf.toString("base64");
  const explicitPlacement = options.namePlacement != null;
  const prompt = buildPrintFileExtractionPrompt(options);

  const mediaPart: OpenAiInputPart = mime.includes("pdf")
    ? { type: "input_file", filename: "print-file.pdf", file_data: `data:${mime};base64,${b64}` }
    : { type: "input_image", image_url: `data:${mime};base64,${b64}`, detail: "high" };
  const parsed = await generateOpenAiStructured<{ jerseys?: Extracted[] }>({
    operation: "print_file_qa",
    schemaName: "print_file_jerseys",
    timeoutMs: 180000,
    metadata: { mime, bytes: buf.length, namePlacement: options.namePlacement ?? "legacy" },
    parts: [{ type: "input_text", text: prompt }, mediaPart],
    schema: {
      type: "object",
      properties: {
        jerseys: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              number: { type: "string" },
              frontNumber: { type: "string" },
              size: { type: "string" },
              ...(explicitPlacement ? {
                frontName: { type: "string" },
                backName: { type: "string" },
                frontPanelVisible: { type: "boolean" },
                backPanelVisible: { type: "boolean" },
              } : {}),
            },
            required: ["name", "number", "frontNumber", "size", ...(explicitPlacement ? ["frontName", "backName", "frontPanelVisible", "backPanelVisible"] : [])],
            additionalProperties: false,
          },
        },
      },
      required: ["jerseys"],
      additionalProperties: false,
    },
  });
  // Keep a jersey if it has a name OR a number - name-only jerseys (bowling,
  // rec, adult league) are valid and must still be diffed against the roster.
  return (parsed.jerseys ?? []).filter((j) => j.name || j.number || (explicitPlacement && (j.frontName || j.backName || j.size)));
}

/** A side-aware comparison must not accept a correct name printed on the wrong side. */
function diffExplicitNamePlacement(
  extracted: Extracted[],
  roster: RosterEntry[],
  placement: NamePlacement,
): { ok: boolean; summary: string; mismatches: Mismatch[] } {
  const mismatches: Mismatch[] = [];
  const remaining = extracted.map((printed) => ({ printed, matched: false }));

  for (const r of roster) {
    // No-names roster text is an identifier, never an instruction to print it.
    const expectedName = placement === "none" ? "" : normName(r.name);
    const expectedNumber = normNumber(r.number);
    const expectedSize = normSize(r.size);
    const candidates = remaining.filter((p) => !p.matched);
    const sameName = (p: typeof remaining[number]) => {
      const names = [p.printed.frontName, p.printed.backName, p.printed.name].map(normName);
      return expectedName ? names.includes(expectedName) : names.every((name) => !name);
    };
    const sameNumber = (p: typeof remaining[number]) => normNumber(p.printed.number) === expectedNumber;
    const sameSize = (p: typeof remaining[number]) => normSize(p.printed.size) === expectedSize;
    // Size tie-breaking preserves duplicate numbers and multiple blank Extras.
    const match = candidates.find((p) => sameName(p) && sameNumber(p) && sameSize(p))
      ?? candidates.find((p) => sameName(p) && sameNumber(p))
      ?? candidates.find((p) => sameName(p) && sameSize(p))
      ?? candidates.find(sameName)
      ?? candidates.find((p) => sameNumber(p) && sameSize(p))
      ?? (expectedNumber ? candidates.find(sameNumber) : candidates.find(sameSize));

    const identity = `${r.name || "Blank-name jersey"}${r.number ? ` #${r.number}` : ""} (${expectedSize})`;
    if (!match) {
      mismatches.push({ kind: "missing", roster: r, detail: `${identity} is on the roster but not on the print file.` });
      continue;
    }
    match.matched = true;
    const p = match.printed;
    const printed = { name: p.frontName || p.backName || p.name, number: p.number, size: p.size };
    const frontName = normName(p.frontName);
    const backName = normName(p.backName);
    const selectedName = placement === "front" ? frontName : backName;
    const otherName = placement === "front" ? backName : frontName;
    const otherSide = placement === "front" ? "BACK" : "FRONT";

    if (p.frontPanelVisible !== true || p.backPanelVisible !== true
      || typeof p.frontName !== "string" || typeof p.backName !== "string") {
      mismatches.push({
        kind: "unverified_name_placement", roster: r, printed,
        detail: `${identity}: FRONT and BACK must both be visible, readable, and confidently paired to verify ${placement === "none" ? "no personal names" : `${placement.toUpperCase()}-only name placement`}. Check the approved proof; do not print until confirmed.`,
      });
    }
    if (!expectedName) {
      if (frontName || backName || normName(p.name)) {
        mismatches.push({
          kind: "unexpected_name", roster: r, printed,
          detail: `${identity}: ${placement === "none" ? "this order has No names selected" : "this roster row has a blank print name"}, but a personal name is printed (${p.frontName ? `FRONT: ${p.frontName}` : ""}${p.frontName && p.backName ? "; " : ""}${p.backName ? `BACK: ${p.backName}` : ""}${!p.frontName && !p.backName ? p.name : ""}). Leave the personal name blank.`,
        });
      }
    } else {
      if (otherName) {
        mismatches.push({
          kind: "wrong_name_placement", roster: r, printed,
          detail: `${identity}: name placement is ${placement.toUpperCase()} ONLY, but a personal name is printed on the ${otherSide}${selectedName ? " as well" : ""}.`,
        });
      }
      if (selectedName !== expectedName && otherName !== expectedName) {
        mismatches.push({
          kind: "name_typo", roster: r, printed,
          detail: `${identity}: expected "${r.name}" on the ${placement.toUpperCase()}, but ${selectedName ? `it reads "${placement === "front" ? p.frontName : p.backName}"` : "the required personal name is missing or unreadable"}.`,
        });
      }
    }
    if (normSize(p.size) !== expectedSize) {
      mismatches.push({ kind: "wrong_size", roster: r, printed, detail: `${identity}: roster says ${expectedSize}, print file shows ${normSize(p.size)}.` });
    }
    if (normNumber(p.number) !== expectedNumber) {
      mismatches.push({ kind: "wrong_number", roster: r, printed, detail: `${identity}: roster number is ${r.number || "blank"}, print file BACK number is ${p.number || "blank"}.` });
    }
    const frontNumber = normNumber(p.frontNumber);
    if (frontNumber && frontNumber !== normNumber(p.number)) {
      mismatches.push({ kind: "wrong_number", roster: r, printed, detail: `${identity}: FRONT chest number (${p.frontNumber}) does not match the BACK number (${p.number || "blank"}).` });
    }
  }
  for (const { printed, matched } of remaining) {
    if (!matched) mismatches.push({
      kind: "extra", printed,
      detail: `${printed.frontName || printed.backName || printed.name || "Blank-name jersey"}${printed.number ? ` #${printed.number}` : ""} (${normSize(printed.size)}) is on the print file but not on the roster.`,
    });
  }
  const ok = mismatches.length === 0;
  return {
    ok,
    summary: ok
      ? `All ${roster.length} roster jerseys match the print file (${extracted.length} jerseys printed). ${placement === "none" ? "No personal names" : `${placement.toUpperCase()}-only personal names`} verified on both panels.`
      : `${mismatches.length} issue${mismatches.length === 1 ? "" : "s"} found across ${roster.length} roster vs ${extracted.length} printed. Name placement: ${placement === "none" ? "no names" : placement}.`,
    mismatches,
  };
}

/** Diff the extracted jerseys against the roster ground truth. */
export function diffPrintFileVsRoster(
  extracted: Extracted[],
  roster: RosterEntry[],
  options: VerifyPrintOptions = {},
): { ok: boolean; summary: string; mismatches: Mismatch[] } {
  if (options.namePlacement != null) return diffExplicitNamePlacement(extracted, roster, options.namePlacement);
  const mismatches: Mismatch[] = [];

  // Front/back number check: when a jersey has a chest number on the front, it
  // must match the big number on the back. Flag any that disagree.
  for (const e of extracted) {
    const front = normNumber(e.frontNumber ?? "");
    const back = normNumber(e.number);
    if (front && back && front !== back) {
      mismatches.push({
        kind: "wrong_number",
        printed: { name: e.name, number: `front ${e.frontNumber} / back ${e.number}`, size: e.size },
        detail: `${e.name || "Jersey"}: FRONT chest number (${e.frontNumber}) does not match the BACK number (${e.number}).`,
      });
    }
  }

  // Track which extracted items got matched so we can flag extras.
  const printedRemaining = extracted.map((e) => ({
    name: e.name,
    number: e.number,
    size: normSize(e.size),
    nName: normName(e.name),
    nNum: normNumber(e.number),
    matched: false,
  }));

  for (const r of roster) {
    const rName = normName(r.name);
    const rNum = normNumber(r.number);
    const rSize = normSize(r.size);

    // 1. Exact match on name + number.
    let idx = printedRemaining.findIndex((p) => !p.matched && p.nName === rName && p.nNum === rNum);
    if (idx >= 0) {
      const p = printedRemaining[idx];
      p.matched = true;
      if (p.size !== rSize) {
        mismatches.push({
          kind: "wrong_size",
          roster: { name: r.name, number: r.number, size: r.size },
          printed: { name: p.name, number: p.number, size: p.size },
          detail: `${r.name}${r.number ? ` #${r.number}` : ""}: roster says ${rSize}, print file shows ${p.size}.`,
        });
      }
      continue;
    }

    // 2. Match on name only (number wrong).
    idx = printedRemaining.findIndex((p) => !p.matched && p.nName === rName);
    if (idx >= 0) {
      const p = printedRemaining[idx];
      p.matched = true;
      mismatches.push({
        kind: "wrong_number",
        roster: { name: r.name, number: r.number, size: r.size },
        printed: { name: p.name, number: p.number, size: p.size },
        detail: `${r.name}: roster #${rNum}, print file #${p.nNum}.`,
      });
      continue;
    }

    // 3. Match on number only - likely name typo. Use Levenshtein to confirm.
    idx = printedRemaining.findIndex((p) => !p.matched && p.nNum === rNum);
    if (idx >= 0) {
      const p = printedRemaining[idx];
      const dist = lev(rName, p.nName);
      // close enough to be confidently a typo, not a different player
      if (dist > 0 && dist <= Math.max(2, Math.floor(rName.length / 3))) {
        p.matched = true;
        mismatches.push({
          kind: "name_typo",
          roster: { name: r.name, number: r.number, size: r.size },
          printed: { name: p.name, number: p.number, size: p.size },
          detail: `Possible name typo: roster "${r.name}" vs printed "${p.name}" (same #${rNum}).`,
        });
        continue;
      }
    }

    // 4. Nothing matched - roster player is missing from the print file.
    mismatches.push({
      kind: "missing",
      roster: { name: r.name, number: r.number, size: r.size },
      detail: `${r.name}${r.number ? ` #${r.number}` : ""} (${rSize}) is on the roster but not on the print file.`,
    });
  }

  // 5. Any printed jerseys we never matched are extras.
  for (const p of printedRemaining) {
    if (!p.matched) {
      mismatches.push({
        kind: "extra",
        printed: { name: p.name, number: p.number, size: p.size },
        detail: `${p.name} #${p.number} (${p.size}) is on the print file but not on the roster.`,
      });
    }
  }

  const ok = mismatches.length === 0;
  let summary = ok
    ? `All ${roster.length} roster players match the print file (${extracted.length} jerseys printed).`
    : `${mismatches.length} issue${mismatches.length === 1 ? "" : "s"} found across ${roster.length} roster vs ${extracted.length} printed.`;
  if (options.namePlacement === null) summary += " Front/back name placement was not recorded on this older order; manually confirm placement against the approved proof.";

  return { ok, summary, mismatches };
}

/** End-to-end: fetch image -> OpenAI -> diff. */
export async function verifyPrintFile(
  imageUrl: string,
  roster: RosterEntry[],
  options: VerifyPrintOptions = {},
): Promise<VerifyResult> {
  return verifyPrintFiles([imageUrl], roster, options);
}

/** Verify one or more print-file sheets against the roster. Jerseys are read
 *  from every sheet and combined before the diff, so a roster split across
 *  multiple files still checks out as one. */
export async function verifyPrintFiles(
  imageUrls: string[],
  roster: RosterEntry[],
  options: VerifyPrintOptions = {},
): Promise<VerifyResult> {
  const urls = imageUrls.filter(Boolean);
  if (urls.length === 0) throw new Error("No print files to verify.");
  const perFile = await Promise.all(urls.map((u) => extractJerseysFromImage(u, options)));
  const extracted = perFile.flat();
  const { ok, summary, mismatches } = diffPrintFileVsRoster(extracted, roster, options);
  return {
    ok,
    summary,
    extracted,
    mismatches,
    verifiedAt: new Date().toISOString(),
    model: OPENAI_VISION_MODEL,
  };
}

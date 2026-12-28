import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { put } from "@vercel/blob";
import { dbEnabled, getDb } from "@/db";
import { designRequests, type AiStudioVersion } from "@/db/schema";
import { getByManageToken } from "@/lib/design-requests";
import { parseDataUrl, watermarkImage, type ImagePart } from "@/lib/jersey-image";
import { generateStudioImage } from "@/lib/studio-image";
import { validProofColors } from "@/lib/slugger-proof";
import { buildProductPrompt, buildRefinePrompt, buildReferencePrompt, hatReferenceAsset, colorName, PRODUCTS } from "@/lib/product-mockups";

export const runtime = "nodejs";
export const maxDuration = 300;

// Give pre-template versions stable numbers before trimming the history.
function numbered(versions: AiStudioVersion[] = []) {
  return versions.map((v, i) => ({ ...v, option: v.option ?? i + 1, revision: v.revision ?? 1 }));
}

// Staff-only AI design studio for a specific design request. "generate" starts
// a fresh mockup from the brief; "refine" edits the current version with a
// change instruction (e.g. from the customer's change request). Every result
// is saved as a new version on the request so anyone can pick up where we left
// off - the persistent memory the owner asked for.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const request = await getByManageToken(token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });

  let body: {
    action?: "generate" | "refine";
    instruction?: string;
    baseUrl?: string;
    style?: string;
    colors?: string[];
    refImage?: string; // staff-uploaded reference, as a data URL
    product?: string;  // jersey | polo | cheer | hat | hype-chain | hoodie | pants | shorts | socks
    sport?: string;    // selected in the studio's Sport -> Item -> Style picker
    proofSport?: string; // human-readable name on the sheet (e.g. Baseball / Softball)
  } = {};
  try { body = await req.json(); } catch {}
  const action = body.action === "refine" ? "refine" : "generate";
  const instruction = (body.instruction ?? "").trim().slice(0, 800);
  // Each proof belongs to its version, even if the picker later changes or
  // staff refine an earlier option.
  let state = request.aiDesignState;
  let versions = numbered(state?.versions);
  const base = action !== "refine" ? undefined : body.baseUrl
    ? versions.find(v => v.cleanUrl === body.baseUrl || v.url === body.baseUrl)
    : versions.at(-1);
  // Match the editor's send order. A newer proof reverting to the original
  // must supersede a previous recolor. Never take a master URL from the client.
  const lastProof = base && request.proofImages?.findLast(url => state?.sentProofs?.[url]?.sourceUrl === base.url);
  const sent = lastProof ? state?.sentProofs?.[lastProof] : undefined;
  const recolored = sent?.masterUrl ? sent : undefined;
  const sport = (base?.sport ?? body.sport ?? "").trim() || request.sport || undefined;
  const proofSport = base?.proofSport || (typeof body.proofSport === "string" && body.proofSport.trim().slice(0, 60)) || sport;
  const staffColors = (body.colors ?? []).map((c) => (c || "").trim()).filter(Boolean).slice(0, 4);
  const palette = recolored?.spec.colors ?? (staffColors.length ? staffColors : base?.colorHexes ?? request.colorHexes ?? []);
  const refImage = parseDataUrl(body.refImage);
  const product = PRODUCTS.find(p => p.id === (base?.product ?? body.product))?.id ?? "jersey";
  const style = (base?.style ?? body.style ?? (product === "jersey" ? request.jerseyStyle : "") ?? "").trim();

  const parts: ImagePart[] = [];

  if (action === "refine") {
    if (!instruction) return NextResponse.json({ error: "Describe the change you want." }, { status: 400 });
    // Base = the current mockup (keep it). The explicitly chosen version, else latest.
    const baseUrl = recolored?.masterUrl || base?.cleanUrl || base?.url;
    if (!baseUrl) return NextResponse.json({ error: "Nothing to revise yet - generate a mockup first." }, { status: 400 });
    // The team's real palette (staff override, else the customer's on-file
    // colors), named so the model can recolor when the change is about color.
    const refineColorList = palette.map(colorName);
    const refineColors = refineColorList.length ? refineColorList.join(", ") : (request.colors || "");
    try {
      const response = await fetch(baseUrl, { redirect: "error" });
      if (!response.ok) throw new Error("Missing artwork");
      const buf = Buffer.from(await response.arrayBuffer());
      parts.push({ text: buildRefinePrompt(product, sport, instruction, !!refImage, refineColors) });
      parts.push({ inline_data: { mime_type: "image/png", data: buf.toString("base64") } });
    } catch {
      return NextResponse.json({ error: "Could not load the base image." }, { status: 502 });
    }
    // An uploaded reference on a revision is a LOGO/GRAPHIC to incorporate per
    // the instruction (e.g. "add this snake logo to the sleeves"), NOT a new
    // base to redraw. Keep the current mockup; use this only as directed.
    if (refImage) {
      parts.push({ text: "SECOND image - a logo/graphic to use ONLY as directed in the change above (e.g. add it where asked). Do not redesign the mockup from it:" });
      parts.push({ inline_data: refImage });
    }
  } else {
    // Map hex codes to human color NAMES - image models ignore raw hex.
    const colorList = palette.map(colorName);
    const colors = colorList.length ? colorList.join(", ") : (request.colors || "team colors");
    const fetchImage = async (url: string, mime = "image/png") => {
      try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const buf = Buffer.from(await response.arrayBuffer());
        return { mime_type: mime, data: buf.toString("base64") };
      } catch { return null; }
    };

    if (product === "hype-chain") {
      // Two LABELED references so the model can't confuse them: our real chain
      // (construction only) and the pendant logo (what the bottom piece is).
      const site = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";
      const chainRef = await fetchImage(`${site}/products/chains/big-baller.jpg`, "image/jpeg");
      // Pendant logo = staff upload, else the customer's first uploaded logo.
      const pendantLogo = refImage ?? (await fetchImage((request.inspirationImages ?? [])[0] ?? ""));
      parts.push({ text: buildProductPrompt(product, {
        sport: sport ?? request.sport, style, colors, teamName: request.teamName,
        vision: request.vision, instruction,
        hasRef: !!(chainRef || pendantLogo), hasPendantLogo: !!pendantLogo,
      }) });
      if (chainRef) {
        parts.push({ text: "REFERENCE CHAIN (match this chain's style/construction, not its colors or pendant):" });
        parts.push({ inline_data: chainRef });
      }
      if (pendantLogo) {
        parts.push({ text: "PENDANT LOGO (the bottom pendant is this logo):" });
        parts.push({ inline_data: pendantLogo });
      }
    } else if (product === "hat") {
      const asset = hatReferenceAsset(style);
      const hatBlank = await fetchImage(`${new URL(req.url).origin}${asset.src}`, asset.mime);
      const seeds: { mime_type: string; data: string }[] = [];
      if (refImage) {
        seeds.push(refImage);
      } else {
        for (const url of (request.inspirationImages ?? []).slice(0, 2)) {
          const seed = await fetchImage(url);
          if (seed) seeds.push(seed);
        }
      }
      parts.push({ text: buildProductPrompt(product, {
        sport: sport ?? request.sport,
        style,
        colors,
        teamName: request.teamName,
        vision: request.vision,
        instruction,
        hasRef: seeds.length > 0,
      }) });
      if (hatBlank) {
        parts.push({ text: `HAT BLANK CONSTRUCTION REFERENCE (${asset.label}): match ONLY this cap's silhouette, panel construction, brim, fit, and closure. Completely remove and ignore its existing embroidery, logo, lettering, colors, retail sticker, and background. Apply the customer's new colors and artwork instead:` });
        parts.push({ inline_data: hatBlank });
      }
      for (const seed of seeds) {
        parts.push({ text: "CUSTOMER LOGO OR HAT STYLE REFERENCE: use its artwork or design direction on the new hat; do not copy any unrelated brand marks:" });
        parts.push({ inline_data: seed });
      }
    } else if (refImage) {
      // Reference-driven: lean on the staff's uploaded image with a minimal
      // prompt. Do NOT inject the design request's team name / vision (that's
      // what forced "Orlando Avengers" and the wrong colors onto everything).
      const refColors = staffColors.length ? staffColors.map(colorName).join(", ") : "";
      // An explicitly picked jersey cut still applies in reference mode.
      const styleLine = product === "jersey" && (body.style ?? "").trim() ? `Make it a ${(body.style ?? "").trim()} jersey cut. ` : "";
      parts.push({ text: buildReferencePrompt(product, { instruction: `${styleLine}${instruction}`.trim(), colors: refColors }) });
      parts.push({ inline_data: refImage });
    } else {
      // Brief-driven: no reference uploaded, so build from the design request
      // (team name, colors, vision) and seed with the customer's logo/reference.
      const seeds: { mime_type: string; data: string }[] = [];
      for (const url of (request.inspirationImages ?? []).slice(0, 2)) {
        const s = await fetchImage(url);
        if (s) seeds.push(s);
      }
      parts.push({ text: buildProductPrompt(product, {
        sport: sport ?? request.sport, style, colors, teamName: request.teamName,
        vision: request.vision, instruction, hasRef: seeds.length > 0,
      }) });
      for (const s of seeds.slice(0, 3)) parts.push({ inline_data: s });
    }

  }

  const result = await generateStudioImage(parts, product,
    action === "generate" ? "staff_design_generation" : "staff_design_refinement");
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  // Save the CLEAN master first (the designer works from this and refines edit
  // from it), then a Slugger-watermarked copy that's what the customer sees.
  const watermarked = await watermarkImage(result.data);
  if (!watermarked || watermarked === result.data) {
    return NextResponse.json({ error: "Could not protect the preview. No proof was sent. Please try again." }, { status: 502 });
  }
  const cleanBlob = await put(`design-studio/${request.reference}-${stamp}-clean.png`, Buffer.from(result.data, "base64"), {
    access: "public", contentType: result.mime, addRandomSuffix: true,
  });
  const blob = await put(`design-studio/${request.reference}-${stamp}.png`, Buffer.from(watermarked, "base64"), {
    access: "public", contentType: "image/png", addRandomSuffix: true,
  });
  const productLabel = product === "hat"
    ? (/snap|trucker/i.test(style) ? "Snapback Hat" : "Fitted Hat")
    : PRODUCTS.find((p) => p.id === product)?.label ?? "Jersey";
  const render = {
    url: blob.url,
    cleanUrl: cleanBlob.url,
    product,
    sport, proofSport, style,
    colorHexes: validProofColors(palette),
    note: (instruction || (action === "generate" ? `${productLabel} mockup` : "revision")).slice(0, 200),
    at: new Date().toISOString(),
  };
  // Rendering can take minutes. Merge into the current document so a sent
  // palette survives, and retry just the append if a coworker added artwork.
  const column = designRequests.aiDesignState;
  for (let attempt = 0; attempt < 3; attempt++) {
    const lastOption = Math.max(state?.lastOption ?? 0, ...versions.map(v => v.option));
    const option = base?.option ?? lastOption + 1;
    const revision = 1 + Math.max(base?.revision ?? 0, ...versions.filter(v => v.option === option).map(v => v.revision));
    const version = { ...render, option, revision };
    const nextState = {
      lastOption: Math.max(option, lastOption),
      // Keep the existing order hints separate from proof-only refinements.
      sport: body.sport?.trim() || request.sport || undefined,
      style: body.style ?? request.jerseyStyle ?? undefined,
      primaryColor: request.colorHexes?.[0],
      secondaryColor: request.colorHexes?.[1],
      teamName: request.teamName,
      versions: [...versions, version].slice(-20),
    };
    const [saved] = await getDb().update(designRequests).set({
      aiDesignState: sql`coalesce(${column}, '{}'::jsonb) || ${JSON.stringify(nextState)}::jsonb`,
    }).where(and(
      eq(designRequests.id, request.id),
      sql`coalesce(${column}->'versions', '[]'::jsonb) = ${JSON.stringify(state?.versions ?? [])}::jsonb`,
    )).returning({ id: designRequests.id });
    if (saved) return NextResponse.json({ ok: true, version, versions: nextState.versions, usedFallback: result.usedFallback });
    const current = await getByManageToken(token);
    if (current?.id !== request.id) break;
    state = current.aiDesignState;
    versions = numbered(state?.versions);
  }
  return NextResponse.json({ error: "This design changed while rendering. Reload the studio to review its latest versions." }, { status: 409 });
}

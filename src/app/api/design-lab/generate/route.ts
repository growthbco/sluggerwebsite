import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { generateJson } from "@/lib/design-assistant";
import { put } from "@vercel/blob";
import { waitUntil } from "@vercel/functions";
import { eq, sql } from "drizzle-orm";
import { getDb, dbEnabled } from "@/db";
import { designLabVisitors } from "@/db/schema";
import { getOrCreateVisitor, tierFor, LAB_COOKIE, encryptCleanUrl, FREE_GENS } from "@/lib/design-lab";
import { watermarkImage, type ImagePart } from "@/lib/jersey-image";
import { generateStudioImage } from "@/lib/studio-image";
import { buildProductPrompt, hatReferenceAsset, productNoun, PRODUCTS, JERSEY_BRANDING, type ProductType } from "@/lib/product-mockups";
import { reserveDesignLabGeneration } from "@/lib/ai-usage";

export const runtime = "nodejs";
export const maxDuration = 300;

// PRIVATE preview of the AI jersey designer (not linked from the site).
// Gated: admin session OR the shared test key. The daily counter is stored in
// Postgres so it applies across every Vercel instance and restart.
const TEST_KEY = process.env.DESIGN_LAB_KEY || "slugger26";

export async function POST(req: Request) {
  let body: {
    key?: string;
    ladder?: boolean;
    product?: string;
    sport?: string;
    style?: string;
    primaryColor?: string;
    secondaryColor?: string;
    teamName?: string;
    backNumber?: string;
    extraColors?: string[];
    idea?: string;
    logo?: string; // data URL
    reference?: string; // data URL of a jersey the customer likes
    previousImage?: string; // data URL, for refinements
    refinement?: string;
  } = {};
  try { body = await req.json(); } catch {}

  const keyed = (await isAdmin()) || body.key === TEST_KEY;
  const isPublic = process.env.DESIGN_LAB_PUBLIC === "true";
  if (!keyed && !isPublic) return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  // Ladder applies to public visitors, and to key holders who ask for it (testing).
  const ladderActive = (isPublic && !keyed) || body.ladder === true;
  let visitorCtx: Awaited<ReturnType<typeof getOrCreateVisitor>> = null;
  if (ladderActive) {
    if (!dbEnabled()) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
    visitorCtx = await getOrCreateVisitor();
    if (!visitorCtx) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
    const tier = tierFor(visitorCtx.visitor);
    if (!tier.allowed) {
      const res = NextResponse.json({ need: tier.need, used: visitorCtx.visitor.generations }, { status: 403 });
      if (visitorCtx.setCookie) res.cookies.set(LAB_COOKIE, visitorCtx.setCookie, { httpOnly: true, maxAge: 31536000, path: "/" });
      return res;
    }
  }
  let capUsage: { used: number; cap: number } | null;
  try {
    capUsage = await reserveDesignLabGeneration();
  } catch (error) {
    console.error("design-lab cap reservation failed:", error);
    return NextResponse.json({ error: "The design lab is briefly unavailable - try again." }, { status: 503 });
  }
  if (!capUsage) return NextResponse.json({ error: "Daily generation cap reached - try tomorrow." }, { status: 429 });

  const clean = (s: string | undefined, n: number) => (s ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);
  const sport = clean(body.sport, 40) || "baseball";
  const style = clean(body.style, 40) || "crew neck";
  // Which product the Sport -> Item -> Style picker landed on (jersey by
  // default). Non-jersey items route through the shared buildProductPrompt.
  const product: ProductType = PRODUCTS.some((p) => p.id === body.product) ? (body.product as ProductType) : "jersey";
  const noun = productNoun(product);
  const STYLE_SPECS: Record<string, string> = {
    "crew neck": "a round crew-neck collar; NO buttons, NO placket, NO zipper",
    "v-neck": "a V-neck collar; NO buttons, NO placket, NO zipper",
    "two-button": "a short two-button placket at the neckline with EXACTLY TWO visible buttons and a sport collar; the placket ends at mid-chest",
    "full-button": "a full button-down front: a placket running the ENTIRE length of the jersey with a visible row of buttons top to bottom, classic baseball collar",
    "quarter-zip": "a stand-up quarter-zip collar with a visible ZIPPER from the neck ending at mid-chest; NO buttons",
    "sleeveless / tank": "a sleeveless tank cut with finished armholes; NO sleeves, NO buttons, NO zipper",
    "reversible": "a sleeveless reversible basketball cut with finished armholes and contrasting trim; NO buttons, NO zipper",
  };
  // Normalize the picker's style label ("Standard Crew Neck", "Two Button") to a
  // STYLE_SPECS key so the construction detail still applies.
  const styleKey = style.toLowerCase().replace(/^standard\s+/, "").replace(/two button/, "two-button").replace(/full button/, "full-button");
  const styleSpec = STYLE_SPECS[styleKey] ?? "";
  const teamName = clean(body.teamName, 40);
  const idea = clean(body.idea, 500);
  const refinement = clean(body.refinement, 500);
  const requestedBackNumber = clean(body.backNumber, 4);
  const backNumber = requestedBackNumber || "12";
  const extraColors = (body.extraColors ?? []).map((x) => clean(String(x), 20)).filter(Boolean).slice(0, 3);

  const parts: ImagePart[] = [];
  const parseDataUrl = (u?: string) => {
    const m = u?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    return m ? { mime_type: m[1], data: m[2] } : null;
  };

  if (body.previousImage && refinement) {
    const prev = parseDataUrl(body.previousImage);
    if (!prev) return NextResponse.json({ error: "Bad previous image" }, { status: 400 });
    // A "make it reversible" or "add the back" request CHANGES the layout, which
    // the normal edit path is deliberately locked against. When that intent is
    // detected (from the Reversible style pick or the request wording), take a
    // restructure path instead: keep the EXACT design but re-render it front +
    // back side by side, and for reversible add the white-based reverse side.
    const wantsReversible = /revers|reverse side|home and away|both sides/i.test(`${style} ${refinement}`);
    const wantsBack = /front and back|both (views|sides)|(add|show|include|generate|missing|need|want)\b[^.]{0,25}\bback\b/i.test(refinement);
    if (wantsReversible || wantsBack) {
      const reverse = wantsReversible
        ? " Present it as a REVERSIBLE basketball jersey (sleeveless tank cut): the primary/home side keeps the current colors, and ALSO show the reverse/away side as a white-based version of the SAME design with the same graphics and accents."
        : " The back shows the same design language as the front with a large centered player number below the shoulders.";
      parts.push({ text: `Restructure this custom ${sport} ${noun} product mockup. KEEP THIS EXACT design from the input image - the same artwork, graphics, logo, lettering, colors, and pattern - do not redraw or simplify anything. Re-render it as a crisp, full-contrast professional product photo, floating ghost-mannequin, pure white background, studio lighting, showing the FRONT (left) and BACK (right) of the SAME jersey side by side.${reverse} No league logos, no watermark. Customer note: ${refinement}.` });
      parts.push({ inline_data: prev });
    } else {
      // Guardrail 1: have Claude turn the customer's loose wording into a precise
      // edit instruction scoped to design elements ("make it lighter" once faded
      // the entire product photo instead of the background pattern).
      let instruction = refinement;
      const interpreted = (await generateJson(
        [
          `A customer is refining an AI mockup of a custom ${sport} ${noun} (a product photo of the garment on a white background). Their request: "${refinement}"`,
          "Rewrite this as ONE precise image-edit instruction for an image model. Rules:",
          "- The request refers to the JERSEY'S DESIGN (patterns, lettering, graphics, trim, colors) unless it explicitly mentions the photo, lighting, or background.",
          "- Words like lighter/darker/softer/transparent mean the intensity of specific design elements, NOT the exposure of the photo or the whole garment.",
          "- COLOR CHANGES: if they ask for a different color (of the jersey, a panel, lettering, or the whole scheme), the instruction must say to RECOLOR those parts while keeping every pattern, graphic, texture, stripe, logo, and layout element exactly where and how it is - a recolor never removes or simplifies the design.",
          "- Name the specific element(s) to change and state that everything else stays identical.",
          'Return ONLY JSON: { "instruction": string }',
        ].join("\n"),
        { type: "OBJECT", properties: { instruction: { type: "STRING" } }, required: ["instruction"] },
      )) as { instruction?: string } | null;
      if (interpreted?.instruction) instruction = interpreted.instruction.slice(0, 600);
      // Guardrail 2: hard rules appended to every refinement.
      parts.push({ text: `Edit this custom ${sport} ${noun} product mockup. ${instruction} STRICT RULES: the output must remain a crisp, full-contrast, professional product photo - floating ghost-mannequin, pure white background, normal exposure and saturation, keeping the same front-and-back side-by-side layout as the input image. NEVER fade, wash out, blur, or change the brightness of the whole photo or the whole garment. Change ONLY the specific design elements mentioned; keep the lettering, fit, framing, and photo quality exactly as they are unless explicitly asked. If the change is a COLOR change, recolor while preserving every existing pattern, graphic, and design detail in place - do not remove, simplify, or redraw them.` });
      parts.push({ inline_data: prev });
    }
  } else if (!(product === "jersey" && /base|soft/i.test(sport))) {
    // Everything except a baseball/softball jersey uses the shared product-aware
    // prompt builder (cheer sets, pants, shorts, hats, socks, chains, AND
    // basketball/flag-football jerseys - so a basketball jersey renders as a
    // sleeveless tank, matching the staff studio).
    const reference = parseDataUrl(body.reference);
    const logo = parseDataUrl(body.logo);
    let hatBlank: { mime_type: string; data: string } | null = null;
    let hatBlankLabel = "";
    if (product === "hat") {
      const asset = hatReferenceAsset(style);
      hatBlankLabel = asset.label;
      try {
        const sampleRes = await fetch(new URL(asset.src, req.url));
        if (sampleRes.ok) {
          hatBlank = {
            mime_type: asset.mime,
            data: Buffer.from(await sampleRes.arrayBuffer()).toString("base64"),
          };
        }
      } catch (error) {
        console.error("hat sample load failed:", error);
      }
    }
    const colorStr = [clean(body.primaryColor, 30), clean(body.secondaryColor, 30), ...extraColors].filter(Boolean).join(", ") || "team colors";
    const prompt =
      buildProductPrompt(product, { sport, style, colors: colorStr, teamName, backNumber: requestedBackNumber, vision: idea, hasRef: !!(reference || logo) }) +
      " Do NOT add any MLB/NBA/NFL or other league logos, pro-team marks, or brand swooshes - only the team's own name and provided logo. No watermark.";
    parts.push({ text: prompt });
    if (hatBlank) {
      parts.push({ text: `HAT BLANK CONSTRUCTION REFERENCE (${hatBlankLabel}): match ONLY this cap's silhouette, panel construction, brim, fit, and closure. Completely remove and ignore its existing embroidery, logo, lettering, colors, retail sticker, and background. Apply the customer's new colors and team artwork instead:` });
      parts.push({ inline_data: hatBlank });
    }
    if (reference) { parts.push({ text: "REFERENCE (style inspiration - recreate the vibe as a NEW original design, don't copy logos):" }); parts.push({ inline_data: reference }); }
    if (logo) { parts.push({ text: "TEAM LOGO (incorporate this naturally):" }); parts.push({ inline_data: logo }); }
  } else {
    const reference = parseDataUrl(body.reference);
    const logo = parseDataUrl(body.logo);
    const prompt = [
      `Professional e-commerce product mockup of a fully custom sublimated ${sport} jersey, ${style} cut, floating ghost-mannequin style, pure white background, studio lighting. Show TWO views side by side in one image: the FRONT of the jersey on the left and the BACK of the same jersey on the right. The back shows the same design language with a large player number ${backNumber} centered below the shoulders.${styleSpec ? ` GARMENT CONSTRUCTION (must match exactly): ${styleSpec}.` : ""}`,
      reference
        ? `A REFERENCE JERSEY image is provided: recreate its overall design language - layout, paneling, stripe/graphic placement, and general vibe - as a NEW original design (do not copy logos or team names from the reference).`
        : "",
      `Primary color ${clean(body.primaryColor, 30) || "black"}, accent color ${clean(body.secondaryColor, 30) || "gold"}${extraColors.length ? `, additional colors: ${extraColors.join(", ")}` : ""}.`,
      teamName ? `The team name "${teamName}" appears across the chest in bold athletic lettering, spelled exactly: ${teamName}.` : "",
      idea ? `Design direction from the customer: ${idea}.` : "",
      logo ? "A TEAM LOGO image is also provided: incorporate that logo naturally into the design (chest or sleeve), keeping it recognizable." : "",
      "Make it look like a premium, print-ready team uniform design - tasteful, modern, athletic. No mannequin, no human, no watermark. Do NOT add any MLB/NBA/NFL or other league logos, pro-team marks, or invented manufacturer swooshes - only the team's own name/logo and the Slugger branding described below.",
      JERSEY_BRANDING,
    ].filter(Boolean).join(" ");
    parts.push({ text: prompt });
    if (reference) {
      parts.push({ text: "REFERENCE JERSEY (style inspiration):" });
      parts.push({ inline_data: reference });
    }
    if (logo) {
      parts.push({ text: "TEAM LOGO (incorporate this):" });
      parts.push({ inline_data: logo });
    }
  }

  try {
    const result = await generateStudioImage(parts, product,
      refinement ? "design_lab_refinement" : "design_lab_generation");
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    const payload: { data: string; mimeType: string } = { data: result.data, mimeType: result.mime };
    // Save the CLEAN master first - the designer handoff uses this; the
    // customer only ever receives the watermarked copy below.
    let cleanToken: string | undefined;
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const cleanBlob = await put(`design-lab/clean/${stamp}.png`, Buffer.from(payload.data, "base64"), {
        access: "public", contentType: payload.mimeType ?? "image/png", addRandomSuffix: true,
      });
      cleanToken = encryptCleanUrl(cleanBlob.url);
    } catch (e) {
      console.error("clean master save failed:", e);
    }

    // Bake a continuous diagonal SLUGGER ATHLETICS watermark across the whole
    // concept so the wording flows through uninterrupted (never cut off behind
    // the mockup) and the artwork can't be shopped to another printer; the
    // clean version only ever exists as the designer's real proof.
    const markedPreview = await watermarkImage(payload.data as string);
    if (!markedPreview || markedPreview === payload.data) {
      return NextResponse.json({ error: "Could not prepare the branded preview. Please try again." }, { status: 502 });
    }
    payload.data = markedPreview;
    const mime = "image/png"; // watermarkImage always returns PNG
    console.log(`design-lab generation #${capUsage.used} of ${capUsage.cap} today`);
    // Keep the invocation alive until the gallery preview and visitor link
    // are saved, without holding up the response to the customer.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const note = [sport, style, teamName, refinement ? `refine: ${refinement}` : idea].filter(Boolean).join(" | ").slice(0, 180);
      waitUntil(put(`design-lab/${stamp}.png`, Buffer.from(payload.data, "base64"), {
        access: "public", contentType: mime, addRandomSuffix: true,
      }).then(async (b) => {
        // Link the render to the visitor so /admin/design-lab shows every
        // lead's concepts (non-fatal).
        try {
          const { designLabRenders } = await import("@/db/schema");
          await getDb().insert(designLabRenders).values({ visitorId: visitorCtx?.visitor.id ?? null, url: b.url, note });
        } catch { console.error("Design Lab preview association failed"); }
      }).catch(() => { console.error("Design Lab preview upload failed"); }));
    } catch { console.error("Could not schedule Design Lab preview"); }
    let ladderState: { used: number; free: number } | undefined;
    if (ladderActive && visitorCtx) {
      const [updated] = await getDb()
        .update(designLabVisitors)
        .set({ generations: sql`${designLabVisitors.generations} + 1` })
        .where(eq(designLabVisitors.id, visitorCtx.visitor.id))
        .returning();
      ladderState = { used: updated.generations, free: FREE_GENS };
    }
    const out = NextResponse.json({ image: `data:${mime};base64,${payload.data}`, cleanToken, usedToday: capUsage.used, capToday: capUsage.cap, ladder: ladderState });
    if (visitorCtx?.setCookie) out.cookies.set(LAB_COOKIE, visitorCtx.setCookie, { httpOnly: true, maxAge: 31536000, path: "/" });
    return out;
  } catch (e) {
    console.error("design-lab error:", e);
    return NextResponse.json({ error: "Generation failed - try again" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { POST as createRequest } from "@/app/api/design-request/create/route";
import { put } from "@vercel/blob";
import { isAdmin } from "@/lib/admin-auth";
import { waitUntil } from "@vercel/functions";
import { and, eq, isNull } from "drizzle-orm";
import { watermarkImage } from "@/lib/jersey-image";
import { proofNumber, validProofColors } from "@/lib/slugger-proof";
import { getDb, dbEnabled } from "@/db";
import { designRequests } from "@/db/schema";
import { decryptCleanUrl } from "@/lib/design-lab";
import { extractAsset, SHEET_LABELS, SHEET_PROMPTS } from "@/lib/design-lab-assets";
import { PRODUCTS, type ProductType } from "@/lib/product-mockups";
import { conceptDecision, AI_CONCEPT_PREP, AI_UNBRANDED_PREP, type ConceptApproval } from "@/lib/ai-concept-handoff";

export const runtime = "nodejs";
export const maxDuration = 300;

const TEST_KEY = process.env.DESIGN_LAB_KEY || "slugger26";

function designProductLabel(product: ProductType, style?: string): string {
  const s = (style ?? "").toLowerCase();
  switch (product) {
    case "cheer": return s.includes("rhinestone") ? "Cheer Uniform (Rhinestone)" : "Cheer Uniform (Set)";
    case "jersey": return "Jersey / Shirt";
    case "polo": return s.includes("pin") ? "Custom Polo - Pin-Dot" : "Custom Polo - Dri-Fit";
    case "hat": return s.includes("fitted") ? "Fitted Hat" : "Snapback Hat";
    case "hoodie": return "Hoodie";
    case "pants": return s.includes("knicker") ? "Knickers" : "Pants";
    case "shorts": return "Shorts";
    case "socks": return "Socks";
    case "jacket": return "Warm-Up Jacket";
    case "hype-chain": return "Hype Chain";
  }
}

// "Proceed with this design": wraps the chosen AI concept + the customer's
// real assets into a normal design request, so the designer gets everything
// through the existing pipeline (Discord thread, emails, fee logic).
export async function POST(req: Request) {
  let body: ConceptApproval & {
    key?: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    smsConsent?: boolean;
    teamName?: string;
    product?: string;
    sport?: string;
    style?: string;
    colorHexes?: string[];
    option?: number;
    revision?: number;
    proofSport?: string;
    backNumber?: string;
    idea?: string;
    estimatedPieces?: string;
    notes?: string;
    concept?: string; // data URL - the chosen AI concept (front+back, watermarked)
    cleanToken?: string; // encrypted URL of the clean master saved at generation time
    logo?: string;
    reference?: string;
  } = {};
  try { body = await req.json(); } catch {}

  const keyed = (await isAdmin()) || body.key === TEST_KEY;
  if (!keyed && process.env.DESIGN_LAB_PUBLIC !== "true") {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }
  if (!body.contactName?.trim() || !body.contactEmail?.trim() || !body.teamName?.trim()) {
    return NextResponse.json({ error: "Name, email, and team name are required." }, { status: 400 });
  }
  let choice: ReturnType<typeof conceptDecision>;
  try { choice = conceptDecision(body, body.product === "jersey"); } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  const product: ProductType = PRODUCTS.some((p) => p.id === body.product)
    ? body.product as ProductType
    : "jersey";
  // Prefer the clean (unwatermarked) master saved at generation time; fall
  // back to the customer's watermarked copy if the token is missing/stale.
  let cleanConcept: { mime: string; data: string } | null = null;
  let cleanUrl: string | null = body.cleanToken ? decryptCleanUrl(body.cleanToken) : null;
  if (cleanUrl) {
    try {
      const res = await fetch(cleanUrl);
      if (res.ok) cleanConcept = { mime: "image/png", data: Buffer.from(await res.arrayBuffer()).toString("base64") };
      else cleanUrl = null;
    } catch { cleanUrl = null; }
  }
  const concept = body.concept?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!concept && !cleanConcept) return NextResponse.json({ error: "No concept image attached." }, { status: 400 });
  if (choice.approved && !cleanUrl) return NextResponse.json({ error: "This saved design could not be verified. Generate or refine the design again before approving it, or send it for review." }, { status: 400 });

  // Upload the customer's chosen assets so the designer gets real files.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  async function upload(name: string, dataUrl: string | undefined): Promise<string | null> {
    const m = dataUrl?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!m) return null;
    try {
      const b = await put(`design-lab/submissions/${stamp}-${name}`, Buffer.from(m[2], "base64"), {
        access: "public", contentType: m[1], addRandomSuffix: true,
      });
      return b.url;
    } catch (e) {
      console.error("design-lab submit upload failed:", name, e);
      return null;
    }
  }
  const conceptB64 = cleanConcept ?? { mime: concept![1], data: concept![2] };
  const [uploadedConceptUrl, logoUrl, referenceUrl] = await Promise.all([
    cleanUrl ? Promise.resolve(null) : upload("concept.png", body.concept),
    upload("logo.png", body.logo),
    upload("reference.png", body.reference),
  ]);
  const conceptUrl = cleanUrl ?? uploadedConceptUrl;
  if (!conceptUrl) return NextResponse.json({ error: "Could not save the concept image." }, { status: 500 });
  const hasRealLogo = Boolean(logoUrl);

  const colorHexes = validProofColors(body.colorHexes);
  const specLine = [
    `TEAM: ${body.teamName.trim()}`,
    body.sport?.trim() ? `SPORT: ${body.sport.trim()}` : "",
    body.style?.trim() ? `STYLE: ${body.style.trim()}` : "",
    body.backNumber?.trim() ? `BACK #: ${body.backNumber.trim().slice(0, 4)}` : "",
  ].filter(Boolean).join(" · ");
  const vision = [
    specLine,
    "AI DESIGN LAB CONCEPT - the customer designed this in our AI lab and wants THIS design produced.",
    choice.approved ? (choice.whiteLabel ? AI_UNBRANDED_PREP : AI_CONCEPT_PREP) : "NOT APPROVED — prepare a proof for customer review before proceeding.",
    "The FIRST inspiration image is the chosen appearance reference (front and back views). Preserve it faithfully.",
    choice.changes ? `CUSTOMER REQUESTED CHANGES: ${choice.changes}` : "",
    logoUrl ? "Their actual team logo file is attached as a separate image - use the real file, not the AI's rendering of it." : "",
    "Production asset sheets (pattern swatch, wordmark on white) are being extracted and will be posted to this thread within a few minutes.",
    referenceUrl ? "They also supplied a reference jersey (style inspiration) - attached." : "",
    body.backNumber?.trim() ? `Back number shown in concept: ${body.backNumber.trim().slice(0, 4)}.` : "",
    body.idea?.trim() ? `Customer's own description: ${body.idea.trim().slice(0, 600)}` : "",
  ].filter(Boolean).join("\n");

  // Keep the user's request context (including first-touch cookies) and run
  // intake on this same deployment. No cross-deployment POST can lose an
  // accepted fee or write a preview submission to the production site.
  const res = await createRequest(new Request(new URL("/api/design-request/create", req.url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      teamName: body.teamName.trim().slice(0, 80),
      sport: (body.sport ?? "").trim().slice(0, 40),
      contactName: body.contactName.trim().slice(0, 80),
      contactEmail: body.contactEmail.trim().slice(0, 120),
      contactPhone: (body.contactPhone ?? "").trim().slice(0, 30) || undefined,
      // The lab captures the phone behind the SMS consent note at the email
      // gate, so a phone on file means they opted in - otherwise proof texts
      // silently skip lab customers (they only get the email).
      smsConsent: body.smsConsent === true || Boolean((body.contactPhone ?? "").trim()),
      vision,
      notes: (body.notes ?? "").trim().slice(0, 500) || undefined,
      colorHexes,
      productTypes: [designProductLabel(product, body.style)],
      jerseyStyle: (body.style ?? "").trim().slice(0, 30) || undefined,
      inspirationImages: [conceptUrl, logoUrl, referenceUrl].filter(Boolean),
      aiConcept: {
        cleanToken: body.cleanToken, decision: body.decision, consentVersion: body.consentVersion,
        changeNotes: body.changeNotes, whiteLabel: choice.whiteLabel, brandingConsentVersion: body.brandingConsentVersion,
      },
      estimatedPieces: (body.estimatedPieces ?? "").trim().slice(0, 20) || undefined,
    }),
  }));
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    return NextResponse.json({ error: data?.error ?? "Could not create the design request." }, { status: res.status === 400 ? 400 : 502 });
  }
  const reference: string = data.reference;
  // A submitted concept should open directly in Studio, even before staff
  // generate anything. Do not feed the sheet or its lettering into AI edits,
  // print extraction or the customer's verified appearance approval.
  if (dbEnabled() && reference) {
    try {
      let preview = uploadedConceptUrl;
      if (cleanConcept) {
        const stamped = await watermarkImage(cleanConcept.data);
        if (stamped !== cleanConcept.data) preview = await upload("preview.png", "data:image/png;base64," + stamped);
      }
      if (!preview) throw new Error("Watermarked preview unavailable");
      const teamName = body.teamName.trim().slice(0, 80);
      const sport = body.sport?.trim().slice(0, 40);
      const style = body.style?.trim().slice(0, 60);
      const proofSport = typeof body.proofSport === "string" ? body.proofSport.trim().slice(0, 60) : sport;
      await getDb().update(designRequests).set({
        aiDesignState: {
          teamName, sport, style, primaryColor: colorHexes[0], secondaryColor: colorHexes[1],
          versions: [{
            fromMaker: true, url: preview, cleanUrl: cleanUrl ?? undefined, product, sport, proofSport, style, colorHexes,
            option: proofNumber(body.option), revision: proofNumber(body.revision),
            note: "Customer concept", at: new Date().toISOString(),
          }],
        },
      }).where(and(eq(designRequests.reference, reference), isNull(designRequests.aiDesignState)));
    } catch (e) {
      // Intake already succeeded. Never prompt a customer to submit twice.
      console.error("Could not seed the submitted concept in Studio", reference, e);
    }
  }
  waitUntil((async () => {
    try {
      const jobs: [keyof typeof SHEET_PROMPTS, string][] = [
        ["pattern-swatch.png", SHEET_PROMPTS["pattern-swatch.png"]],
        ["wordmark.png", SHEET_PROMPTS["wordmark.png"]],
      ];
      if (!hasRealLogo) {
        jobs.push(["emblem.png", SHEET_PROMPTS["emblem.png"]]);
      }
      const results = await Promise.all(jobs.map(async ([name, prompt]) => {
        const b64 = await extractAsset(conceptB64, choice.whiteLabel
          ? prompt + " Exclude all Slugger Athletics marks, including the SA logo, neck label and size tag. Preserve the team artwork."
          : prompt);
        return b64 ? await upload(name, `data:image/png;base64,${b64}`) : null;
      }));
      const found = results.map((url, i) => ({ url, label: SHEET_LABELS[jobs[i][0]] })).filter((r): r is { url: string; label: string } => Boolean(r.url));
      if (!found.length) { console.error("design-lab: all extractions failed for", reference); return; }
      if (dbEnabled()) {
        const db = getDb();
        const [row] = await db.select({ id: designRequests.id, imgs: designRequests.inspirationImages, thread: designRequests.discordThreadId })
          .from(designRequests).where(eq(designRequests.reference, reference)).limit(1);
        if (row) {
          await db.update(designRequests)
            .set({ inspirationImages: [...(row.imgs ?? []), ...found.map((f) => f.url)] })
            .where(eq(designRequests.id, row.id));
          const hook = process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL;
          if (hook && row.thread) {
            await fetch(`${hook}?thread_id=${row.thread}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                username: "Slugger AI Design Lab",
                content: `📦 **Production asset sheets - ${body.teamName?.trim()}${body.sport ? ` (${body.sport}${body.style ? `, ${body.style}` : ""})` : ""} - ${reference}**\n`
                  + (choice.approved
                    ? (choice.whiteLabel ? AI_UNBRANDED_PREP : AI_CONCEPT_PREP) + "\n"
                    : "Not approved — customer proof review is still required.\n")
                  + found.map((f) => `${f.label}: ${f.url}`).join("\n"),
                embeds: found.slice(0, 4).map((f) => ({ image: { url: f.url } })),
              }),
            }).catch((e) => console.error("asset thread post failed:", e));
          }
        }
      }
      console.log(`design-lab: posted ${found.length} asset sheets for ${reference}`);
    } catch (e) {
      console.error("design-lab background extraction failed:", e);
    }
  })());
  return NextResponse.json(data);
}

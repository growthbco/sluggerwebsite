import { NextResponse } from "next/server";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { dbEnabled } from "@/db";
import {
  createDesignRequest,
  setDiscordThreadId,
  findReturningCustomerRef,
  formatProducts,
} from "@/lib/design-requests";
import { postDesignRequestToDiscord } from "@/lib/discord";
import { emailDesignRequestToDesigner, emailDesignRequestConfirmation } from "@/lib/email";
import { refCodeFromCookie } from "@/lib/referral-cookie";
import { attributionFromCookie } from "@/lib/attribution";
import { decryptCleanUrl } from "@/lib/design-lab";
import { conceptDecision, type ConceptApproval } from "@/lib/ai-concept-handoff";
import { isBrandingProject } from "@/lib/branding-choice";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!dbEnabled()) {
    return NextResponse.json(
      { error: "Design requests need the database configured (DATABASE_URL)." },
      { status: 503 },
    );
  }

  let body: {
    teamName?: string;
    sport?: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    smsConsent?: boolean;
    vision?: string;
    colors?: string;
    colorHexes?: string[];
    notes?: string;
    productTypes?: string[];
    jerseyStyle?: string;
    inspirationImages?: string[];
    neededBy?: string;
    estimatedPieces?: string;
    delaysAck?: boolean;
    aiConcept?: ConceptApproval & { cleanToken?: string };
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (!body.teamName || !body.contactName || !body.contactEmail) {
    return NextResponse.json({ error: "Team name, your name, and email are required." }, { status: 400 });
  }
  const productTypes = Array.isArray(body.productTypes)
    ? body.productTypes.filter(p => typeof p === "string").map(p => p.trim()).filter(Boolean).slice(0, 12)
    : [];
  if (productTypes.length === 0) {
    return NextResponse.json({ error: "Pick at least one product you'd like us to mock up." }, { status: 400 });
  }
  let approvedConceptUrl: string | undefined;
  let whiteLabel: boolean | undefined;
  let conceptChanges: string | undefined;
  if (body.aiConcept) {
    try {
      const choice = conceptDecision(body.aiConcept, isBrandingProject(productTypes));
      if (choice.approved) {
        const verifiedUrl = body.aiConcept.cleanToken ? decryptCleanUrl(body.aiConcept.cleanToken) : null;
        if (!verifiedUrl || verifiedUrl !== body.inspirationImages?.[0]) throw new Error("The approved design reference could not be verified.");
        approvedConceptUrl = verifiedUrl;
        whiteLabel = choice.whiteLabel;
      }
      conceptChanges = choice.changes || undefined;
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
  }
  if ((body.sport != null && typeof body.sport !== "string") || (body.jerseyStyle != null && typeof body.jerseyStyle !== "string")) {
    return NextResponse.json({ error: "Choose a valid sport and jersey style." }, { status: 400 });
  }
  const jerseyStyle = body.jerseyStyle?.trim() || undefined;
  const garmentIssue = garmentPriceIssue({ items: productTypes, jerseyStyle, sport: body.sport }, false);
  if (garmentIssue) return NextResponse.json({ error: garmentIssue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 400 });
  // Human-readable "what to mock up" line for the designer (Discord + email).
  const products = formatProducts(productTypes, jerseyStyle);

  // Valid #RRGGBB hexes picked from the wheel; fold them into the designer's
  // colors line so email/Discord show the exact codes alongside any notes.
  const colorHexes = (body.colorHexes ?? [])
    .map((h) => String(h).trim().toUpperCase())
    .filter((h) => /^#[0-9A-F]{6}$/.test(h))
    .slice(0, 12);
  const colorsForDesigner = [colorHexes.join(", "), body.colors?.trim()].filter(Boolean).join(" · ");
  if (!body.vision && !(body.inspirationImages?.length)) {
    return NextResponse.json(
      { error: "Add a description of your vision, or upload at least one inspiration image." },
      { status: 400 },
    );
  }

  // Design is free (the $35 fee was retired). Still tag returning customers
  // for reporting; everyone else is simply "no_fee". Both go straight into the
  // designer pipeline - there's no payment step anymore.
  const priorRef = await findReturningCustomerRef(body.contactEmail);
  const feeWaivedReason = priorRef ? "returning_customer" : "no_fee";
  const feeWaivedRef = priorRef ?? null;

  try {
    const { id: requestId, reference, statusToken, manageToken, rush, neededBy } = await createDesignRequest({
      teamName: body.teamName,
      sport: body.sport,
      contactName: body.contactName,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,
      vision: body.vision,
      colors: body.colors,
      notes: body.notes,
      productTypes,
      jerseyStyle,
      colorHexes,
      inspirationImages: body.inspirationImages ?? [],
      neededBy: body.neededBy,
      estimatedPieces: (body.estimatedPieces ?? "").trim().slice(0, 20) || undefined,
      delaysAck: Boolean(body.delaysAck),
      feeWaivedReason,
      feeWaivedRef,
      approvedConceptUrl,
      whiteLabel,
      conceptChanges,
    });

    // Active SMS opt-in from the form: stamped so order updates can be texted.
    if (body.smsConsent === true && body.contactPhone) {
      try {
        const { getDb } = await import("@/db");
        const { designRequests } = await import("@/db/schema");
        const { eq } = await import("drizzle-orm");
        await getDb().update(designRequests).set({ smsOptInAt: new Date() }).where(eq(designRequests.id, requestId));
      } catch (e) { console.error("sms opt-in stamp failed:", e); }
    }

    // First-touch attribution: where this requester originally came from.
    let source: string | null = null;
    try {
      const firstTouch = await attributionFromCookie();
      source = body.aiConcept
        ? (firstTouch ? `AI Design Lab · ${firstTouch}`.slice(0, 200) : "AI Design Lab")
        : firstTouch;
      if (source) {
        const { getDb } = await import("@/db");
        const { designRequests } = await import("@/db/schema");
        const { eq } = await import("drizzle-orm");
        await getDb().update(designRequests).set({ source }).where(eq(designRequests.id, requestId));
      }
    } catch (e) { console.error("attribution stamp failed:", e); }

    // If this coach arrived via a referral link, record the attribution now
    // (independent of any fee payment). The reward settles when their team
    // order is actually paid.
    try {
      const refCode = await refCodeFromCookie();
      if (refCode) {
        const { attributeReferral } = await import("@/lib/customers");
        await attributeReferral(body.contactEmail, refCode);
      }
    } catch (e) { console.error("referral attribution (design request) failed:", e); }

    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const statusUrl = `${SITE}/design/status/${statusToken}`;
    const manageUrl = `${SITE}/design/manage/${manageToken}`;

    // Design is free: notify the designer + client immediately. (`waived` is
    // always true now - there's no payment path.)
    {
      const discordResult = await postDesignRequestToDiscord({
        reference,
        teamName: body.teamName,
        sport: body.sport,
        products,
        vision: body.vision,
        colors: colorsForDesigner || undefined,
        inspirationImages: body.inspirationImages ?? [],
        manageUrl,
        neededBy,
        rush,
        estimatedPieces: body.estimatedPieces,
        source,
        appearanceApproved: Boolean(approvedConceptUrl),
        whiteLabel,
      });
      if (discordResult.threadId) {
        try { await setDiscordThreadId(requestId, discordResult.threadId); } catch (e) { console.error("setDiscordThreadId failed:", e); }
        if (approvedConceptUrl) {
          const { getDb } = await import("@/db");
          const { teamOrders } = await import("@/db/schema");
          const { eq } = await import("drizzle-orm");
          await getDb().update(teamOrders).set({ discordThreadId: discordResult.threadId }).where(eq(teamOrders.designRequestId, requestId));
        }
      }
      await Promise.allSettled([
        emailDesignRequestToDesigner({
          appearanceApproved: Boolean(approvedConceptUrl),
          whiteLabel,
          reference,
          teamName: body.teamName,
          sport: body.sport,
          contactName: body.contactName,
          contactEmail: body.contactEmail,
          contactPhone: body.contactPhone,
          products,
          vision: body.vision,
          colors: colorsForDesigner || undefined,
          inspirationImages: body.inspirationImages ?? [],
          manageUrl,
          neededBy,
          rush,
        }),
        emailDesignRequestConfirmation({
          to: body.contactEmail,
          teamName: body.teamName,
          reference,
          statusUrl,
          appearanceApproved: Boolean(approvedConceptUrl),
          whiteLabel,
          changesRequested: Boolean(conceptChanges),
        }),
      ]);
      return NextResponse.json({
        ok: true,
        reference,
        statusUrl,
        waived: true,
        waivedReason: feeWaivedReason,
        priorRef,
        appearanceApproved: Boolean(approvedConceptUrl),
        whiteLabel,
      });
    }
  } catch (e) {
    console.error("createDesignRequest failed:", e);
    return NextResponse.json({ error: "Could not save your design request" }, { status: 500 });
  }
}

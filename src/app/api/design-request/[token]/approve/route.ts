import { artworkReviewMode, validArtworkSelection } from "@/lib/artwork-review";
import { artworkForExtraction } from "@/lib/slugger-proof";
import { BRANDING_CONSENT_VERSION, isBrandingLocked, isBrandingProject } from "@/lib/branding-choice";
import { NextResponse } from "next/server";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { waitUntil } from "@vercel/functions";
import { dbEnabled } from "@/db";
import { getByStatusToken, approveDesign, customerProofs } from "@/lib/design-requests";
import { getByDesignRequestId, customerRosterLockMessage, provisionTeamOrderForApprovedDesign } from "@/lib/team-orders";
import { generateAssetSheets, hasAssetSheets } from "@/lib/design-lab-assets";
import { postDesignThreadUpdate } from "@/lib/discord";
import { scheduleDiscordThreadSummaryRefresh } from "@/lib/discord-project-summary";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;

  const request = await getByStatusToken(token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const reviewMode = artworkReviewMode(request);
  const garmentIssue = garmentPriceIssue({ items: request.productTypes, jerseyStyle: request.jerseyStyle, sport: request.sport }, false);
  if (garmentIssue && !reviewMode) return NextResponse.json({ error: garmentIssue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 409 });
  const { current } = customerProofs(request);
  const body = await req.json().catch(() => null);
  if ((body?.reviewMode ?? null) !== reviewMode) {
    return NextResponse.json({ error: "Refresh the page to review the latest artwork options." }, { status: 409 });
  }
  const requested: unknown = body?.approvedUrls ?? (body?.approvedUrl ? [body.approvedUrl] : []);
  if (!Array.isArray(requested) || !requested.length || requested.some((url) => typeof url !== "string" || !url)) {
    return NextResponse.json({ error: "Choose at least one proof to approve." }, { status: 400 });
  }
  const existing = request.approvedDesignUrls?.length ? request.approvedDesignUrls : request.approvedDesignUrl ? [request.approvedDesignUrl] : [];
  const approvedUrls = [...new Set<string>(requested)].filter((url) => !existing.includes(url));
  if ((reviewMode ? requested : approvedUrls).some((url) => !current.includes(url))) {
    return NextResponse.json({ error: "The proofs have changed. Refresh and review your choices again." }, { status: 409 });
  }
  const order = await getByDesignRequestId(request.id);
  if (reviewMode && (order || request.archivedAt || !validArtworkSelection(reviewMode, [...existing, ...approvedUrls], request.proofLabels))) {
    return NextResponse.json({ error: "Review your selection again or contact us to check these options." }, { status: 409 });
  }
  if (["cancelled", "ordered"].includes(request.status) || (order && (customerRosterLockMessage(order) || !["draft", "collecting"].includes(order.status)))) {
    return NextResponse.json({ error: "This order is closed for artwork changes. Please contact us." }, { status: 409 });
  }
  // A page opened before branding selection was available may approve
  // artwork only. It can neither add a fee nor undo an existing decision.
  const eligible = isBrandingProject(request.productTypes);
  const hasChoice = "whiteLabel" in body || "brandingConsentVersion" in body;
  if ((reviewMode === "mixed" || reviewMode === "jersey-caps") && !hasChoice) {
    return NextResponse.json({ error: "Refresh to confirm the jersey branding." }, { status: 409 });
  }
  if (hasChoice && (!eligible || typeof body.whiteLabel !== "boolean" ||
      body.brandingConsentVersion !== BRANDING_CONSENT_VERSION)) {
    return NextResponse.json({ error: "Refresh and confirm the branding for your order before approving." }, { status: 400 });
  }
  const existingBranding = Boolean(order?.whiteLabel ?? request.whiteLabel);
  const whiteLabel: boolean = hasChoice ? body.whiteLabel : existingBranding;
  if (whiteLabel !== existingBranding && body.expectedWhiteLabel !== undefined && body.expectedWhiteLabel !== existingBranding) {
    return NextResponse.json({ error: "The branding on this order changed. Refresh and confirm your selection." }, { status: 409 });
  }
  if (whiteLabel !== existingBranding && (isBrandingLocked(order) || !approvedUrls.length)) {
    return NextResponse.json({ error: "This order’s branding has already been confirmed. Please contact us before changing it." }, { status: 409 });
  }
  try {
    if (!approvedUrls.length) {
      if (request.status !== "approved") return NextResponse.json({ error: "Choose a new proof to approve." }, { status: 400 });
      if (!order && !reviewMode) await provisionTeamOrderForApprovedDesign(request);
      return NextResponse.json({ ok: true, alreadyApproved: true });
    }
    const saved = await approveDesign(request.id, approvedUrls, request, hasChoice ? { whiteLabel, order } : undefined);
    if (!saved) {
      return NextResponse.json({ error: "Your order changed. Refresh and check your selections." }, { status: 409 });
    }

    if (reviewMode) {
      // No automatic order, label, charge, or print handoff for artwork-only reviews.
      if (request.discordThreadId) {
        await postDesignThreadUpdate({
          threadId: request.discordThreadId,
          title: "Artwork only · " + request.teamName + " (" + request.reference + ")",
          description: "Customer approved " + saved.map(u => request.proofLabels?.[u] || "artwork").join(", ").slice(0, 1000)
            + ". " + (eligible ? (whiteLabel ? "Remove Slugger branding. " : "Use standard Slugger branding. ") : "")
            + "Hold production. Staff will confirm the order details separately.",
          username: "Slugger Design Requests",
        }).catch(() => console.warn("Artwork approval notice unavailable", request.reference));
        scheduleDiscordThreadSummaryRefresh(request.discordThreadId);
      }
      return NextResponse.json({ ok: true, reviewMode });
    }

    // Individual trace-ready asset sheets (pattern / wordmark / emblem) from the
    // approved artwork, same as the AI lab produces. Guarded + backgrounded so a
    // design that already has them (e.g. an AI-lab submission) isn't redone.
    if (!hasAssetSheets(request.inspirationImages)) {
      waitUntil(
        generateAssetSheets({
          designId: request.id,
          reference: request.reference,
          teamName: request.teamName,
          sport: request.sport,
          style: request.jerseyStyle,
          threadId: request.discordThreadId,
          currentImages: request.inspirationImages ?? [],
          sourceImageUrl: artworkForExtraction(request.aiDesignState, approvedUrls[0]),
        }).catch((e) => console.error("generateAssetSheets (approve) failed:", e)),
      );
    }

    // Provision the team order right here so the customer's SAME link
    // (/design/status) rolls straight into roster entry - no separate
    // team-order form or link to hand out. Idempotent: skip if one already
    // exists for this design. Defaults: recommended Mesh material, items from
    // the intake, SMS consent + rush carried over from the design.
    const provisionedOrder = await provisionTeamOrderForApprovedDesign({ ...request, approvedDesignUrl: saved[0], whiteLabel });
    const brandingNote = whiteLabel
      ? "\n\n⚠️ WHITE-LABEL ORDER. Omit the SA back logo, branded neck label and branded size tag on every piece, even if shown in the artwork."
      : eligible ? "\n\nStandard Slugger branding applies. Include the SA back logo, neck label and size tag." : "";

    // Post into the same Discord thread so the team sees the approval inline.
    await postDesignThreadUpdate({
      threadId: request.discordThreadId ?? undefined,
      title: `✅ Approved - ${request.teamName} (${request.reference})`,
      description: `Client approved ${approvedUrls.length === 1 ? "the design" : `${approvedUrls.length} designs`}. ${approvedUrls.map((url) => request.proofLabels?.[url] || url).join(", ").slice(0, 1200)}. Their order (${provisionedOrder?.reference ?? "team order"}) is set up and they're filling their roster on the same link.${brandingNote}\n\n⚠️ DO NOT START PRODUCTION YET. Approval is not payment - production starts only after the customer pays ${provisionedOrder?.rushShipping ? "the Rush order in full" : "their 50% deposit"}.`,
      imageUrl: approvedUrls[0],
      username: "Slugger Design Requests",
    });
    scheduleDiscordThreadSummaryRefresh(request.discordThreadId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("approveDesign failed:", e);
    return NextResponse.json({ error: "Could not approve" }, { status: 500 });
  }
}

import { artworkReviewMode } from "@/lib/artwork-review";
import { artworkForExtraction } from "@/lib/slugger-proof";
import { NextResponse } from "next/server";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { waitUntil } from "@vercel/functions";
import { dbEnabled } from "@/db";
import { getByManageToken, toggleApprovedDesign } from "@/lib/design-requests";
import { requireApiRole } from "@/lib/admin-auth";
import { getByDesignRequestId, provisionTeamOrderForApprovedDesign } from "@/lib/team-orders";
import { generateAssetSheets, hasAssetSheets } from "@/lib/design-lab-assets";
import { postDesignThreadUpdate } from "@/lib/discord";
import { scheduleDiscordThreadSummaryRefresh } from "@/lib/discord-project-summary";

export const runtime = "nodejs";

// Staff/designer toggles a proof in/out of the APPROVED set (manage token =
// staff-only, same as proof upload). A project can have several approved
// designs at once - jersey, hat, hoodie, pants each have their own final
// mockup. Every change posts the exact image into the Discord thread so the
// designer always builds from the right versions.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const { token } = await params;
  const request = await getByManageToken(token);
  if (!request) return NextResponse.json({ error: "Link not found" }, { status: 404 });

  let body: { url?: string; approved?: boolean; label?: string; attachFinal?: boolean } = {};
  try { body = await req.json(); } catch {}

  const url = body.url ?? "";
  const approved = body.approved !== false;
  if (approved && artworkReviewMode(request)) {
    return NextResponse.json({ error: "This artwork needs customer review. No order will be created." }, { status: 409 });
  }
  const garmentIssue = garmentPriceIssue({ items: request.productTypes, jerseyStyle: request.jerseyStyle, sport: request.sport }, false);
  if (approved && garmentIssue) return NextResponse.json({ error: garmentIssue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 409 });
  const knownProofs = new Set([
    ...(request.proofImages ?? []),
    ...(request.proofReviewUrls ?? []),
    ...(request.supersededProofUrls ?? []),
  ]);
  const linked = await getByDesignRequestId(request.id);
  const ordered = !!linked && (!["draft", "collecting"].includes(linked.status) || !!linked.depositPaidAt || !!linked.invoicePaidAt);
  const attach = body.attachFinal === true;
  if (ordered || attach || request.status === "ordered") {
    const gate = await requireApiRole("production");
    if (!gate.ok) return NextResponse.json({ error: "Sign in to update order artwork." }, { status: gate.status });
  }
  if (attach) {
    const upload = URL.parse(url);
    if (!approved || !ordered || !upload || upload.protocol !== "https:" ||
      !upload.hostname.endsWith(".public.blob.vercel-storage.com") || !upload.pathname.startsWith("/design-proofs/")) {
      return NextResponse.json({ error: "Choose an uploaded final for this existing order." }, { status: 400 });
    }
  } else if (!knownProofs.has(url)) {
    return NextResponse.json({ error: "That proof no longer belongs to this request." }, { status: 400 });
  }

  // Approving requires a name so it's identifiable everywhere (store, roster).
  const label = (body.label ?? "").trim().slice(0, 60);
  if (approved && !label && !request.proofLabels?.[url]) {
    return NextResponse.json({ error: "Name this design before approving it." }, { status: 400 });
  }

  try {
    const result = await toggleApprovedDesign(request, url, approved, label, { attach, ordered });
    if (!result) return NextResponse.json({ error: "This design has changed, is in use on a roster, or is locked. Refresh and verify the order before making changes." }, { status: 409 });
    const provisionedOrder = approved && !linked && request.status !== "ordered"
      ? await provisionTeamOrderForApprovedDesign({ ...request, approvedDesignUrl: result.urls[0] }) : linked;
    const n = result.urls.length;
    await postDesignThreadUpdate({
      threadId: request.discordThreadId ?? undefined,
      title: approved
        ? `✅ Approved design - ${request.teamName} (${request.reference})`
        : `↩️ Removed from approved - ${request.teamName} (${request.reference})`,
      description: approved
        ? `This image is confirmed as an approved design (${n} approved in total). Build the print files from the approved versions only.`
        : `This image is NO LONGER approved - do not build from it. ${n} approved design${n === 1 ? "" : "s"} remain${n === 1 ? "s" : ""}.`,
      imageUrl: url,
      username: "Slugger Design Requests",
      mention: approved,
    });
    scheduleDiscordThreadSummaryRefresh(request.discordThreadId);

    // Parity with the AI lab: on approval, generate the individual trace-ready
    // asset sheets (pattern / wordmark / emblem) from the approved artwork and
    // drop them into the thread - so designs approved manually here get the same
    // files, not just the mockup. Backgrounded (image model is slow); guarded so
    // it only runs the first time a design gets an approved image.
    if (approved && !hasAssetSheets(request.inspirationImages)) {
      waitUntil(
        generateAssetSheets({
          designId: request.id,
          reference: request.reference,
          teamName: request.teamName,
          sport: request.sport,
          style: request.jerseyStyle,
          threadId: request.discordThreadId,
          currentImages: request.inspirationImages ?? [],
          sourceImageUrl: artworkForExtraction(request.aiDesignState, url),
        }).catch((e) => console.error("generateAssetSheets (set-approved) failed:", e)),
      );
    }
    return NextResponse.json({ ok: true, urls: result.urls, sku: result.sku, orderReference: provisionedOrder?.reference ?? null });
  } catch (e) {
    console.error("toggleApprovedDesign failed:", e);
    return NextResponse.json({ error: "Could not update the approved designs" }, { status: 500 });
  }
}

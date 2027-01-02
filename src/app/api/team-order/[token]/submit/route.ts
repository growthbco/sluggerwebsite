import { approvedDesignColors, approvedDesignOptions } from "@/lib/approved-design-options";
import { NextResponse } from "next/server";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { waitUntil } from "@vercel/functions";
import { autoInvoiceOnSubmit } from "@/lib/team-order-invoicing";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getByManageToken, getRoster, submitTeamOrder, teamOrderDiscordHandoff } from "@/lib/team-orders";
import { rosterRowIssue } from "@/lib/roster-validation";
import { minPiecesForItems } from "@/lib/order-items";
import { postTeamOrderToDiscord } from "@/lib/discord";
import { markOrdered, getById, approvedMockupImages } from "@/lib/design-requests";
import { scheduleDiscordThreadSummaryRefresh } from "@/lib/discord-project-summary";
import { computeTeamOrderQuote } from "@/lib/team-order-pricing";
import { buildCustomerOrderSpec } from "@/lib/order-spec";
import { isNamePlacement, resolveNamePlacement, type NamePlacement } from "@/lib/name-placement";

export const runtime = "nodejs";

// Coach submits the order via their private manage link: locks self-entry and
// posts the final roster into the order's Design Requests forum thread.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const { token } = await params;

  let deliveryTermsAccepted = false;
  let specConfirmed = false;
  let reviewedRush: boolean | undefined;
  let reviewedWhiteLabel: boolean | undefined;
  let reviewedTotal: number | undefined;
  let requestedLocalPickup: boolean | undefined;
  let reviewedNamePlacement: NamePlacement | null | undefined;
  try {
    const body = await req.json();
    deliveryTermsAccepted = body.deliveryTermsAccepted === true;
    specConfirmed = body.specConfirmed === true;
    reviewedRush = typeof body.rushShipping === "boolean" ? body.rushShipping : undefined;
    reviewedWhiteLabel = typeof body.reviewedWhiteLabel === "boolean" ? body.reviewedWhiteLabel : undefined;
    reviewedTotal = Number.isInteger(body.reviewedTotalCents) ? body.reviewedTotalCents : undefined;
    requestedLocalPickup = typeof body.localPickup === "boolean" ? body.localPickup : undefined;
    reviewedNamePlacement = body.reviewedNamePlacement === null || isNamePlacement(body.reviewedNamePlacement)
      ? body.reviewedNamePlacement : undefined;
  } catch {
    // A missing/invalid body cannot count as an affirmative acceptance.
  }
  if (!deliveryTermsAccepted) {
    return NextResponse.json({ error: "Please accept the delivery and carrier-delay policy before submitting." }, { status: 400 });
  }
  if (!specConfirmed) {
    return NextResponse.json({ error: "Please confirm the order specification before submitting." }, { status: 400 });
  }

  const order = await getByManageToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const garmentIssue = garmentPriceIssue(order);
  if (garmentIssue) return NextResponse.json({ error: garmentIssue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 409 });
  if (!["draft", "collecting"].includes(order.status) || order.depositPaidAt || order.invoicePaidAt || order.invoiceUrl || order.fullInvoiceUrl) {
    return NextResponse.json({ error: "Already submitted." }, { status: 409 });
  }

  const roster = await getRoster(order.id);
  if (roster.length === 0) {
    return NextResponse.json({ error: "Add at least one player before submitting." }, { status: 400 });
  }
  // Elevated per-item minimums (e.g. cheer sets require 12). Default-6 items
  // aren't hard-blocked here, preserving existing jersey flows.
  const minPieces = minPiecesForItems(order.items);
  if (minPieces > 6 && roster.length < minPieces) {
    return NextResponse.json(
      { error: `This order has a ${minPieces}-piece minimum. You have ${roster.length} - add ${minPieces - roster.length} more to submit.` },
      { status: 400 },
    );
  }

  if ((reviewedWhiteLabel ?? false) !== Boolean(order.whiteLabel)) {
    return NextResponse.json({ error: "The Slugger branding option changed. Refresh and review the order before submitting." }, { status: 409 });
  }
  if (reviewedRush !== order.rushShipping || reviewedTotal !== computeTeamOrderQuote(order, roster).totalCents) {
    return NextResponse.json({ error: "Your price or production speed changed. Refresh and review the current total before submitting." }, { status: 409 });
  }

  // An old tab must not accept a different personalization setting than the
  // one the customer saw. Legacy orders may still follow their approved proof.
  const currentNamePlacement = resolveNamePlacement(order);
  if (reviewedNamePlacement !== currentNamePlacement && !(reviewedNamePlacement === undefined && order.namePlacement == null)) {
    return NextResponse.json({ error: "Name placement changed. Refresh and confirm the current order summary before submitting." }, { status: 409 });
  }

  const design = order.designRequestId ? await getById(order.designRequestId) : null;
  const designProofs = design ? approvedDesignOptions(approvedMockupImages(design), design.proofLabels) : [];
  for (const [index, row] of roster.entries()) {
    const issue = rosterRowIssue(row, order.items ?? ["jersey"], order.sport, designProofs, order.jerseyStyle);
    if (issue) return NextResponse.json({ error: `Row ${index + 1} — ${issue}` }, { status: 409 });
  }
  const hasApprovedDesign = Boolean(
    order.approvedDesignUrl ||
      (design &&
        (design.status === "approved" || design.status === "ordered") &&
        (design.approvedDesignUrls?.length || design.approvedDesignUrl)),
  );
  if (!hasApprovedDesign) {
    return NextResponse.json(
      {
        code: "DESIGN_REQUIRED",
        error: "An approved design is required before you can submit this order. You can keep building the roster while the design is finished.",
      },
      { status: 409 },
    );
  }

  try {
    const localPickup = requestedLocalPickup ?? order.localPickup;
    if (localPickup !== order.localPickup) {
      await getDb()
        .update(teamOrders)
        .set({ localPickup, shippingChargedCents: null, updatedAt: new Date() })
        .where(eq(teamOrders.id, order.id));
    }
    const orderForSubmission = { ...order, localPickup };
    const preview = design
      ? {
          neededBy: design.neededBy,
          colors: approvedDesignColors(design, designProofs),
          designs: designProofs,
        }
      : null;
    const spec = buildCustomerOrderSpec(orderForSubmission, roster, preview, computeTeamOrderQuote(orderForSubmission, roster));
    await submitTeamOrder(order.id, new Date(), spec, order.rushShipping, {
      namePlacement: order.namePlacement,
      requiresNames: order.requiresNames,
    }, order.whiteLabel);
    // Linked orders post into the design's existing thread (one project, one
    // thread); standalone orders get their own thread in the same forum.
    const { discordThreadId, designerSchedule } = await teamOrderDiscordHandoff(order.id);
    await postTeamOrderToDiscord(
      {
        designerSchedule,
        reference: order.reference,
        teamName: order.teamName,
        contactName: order.contactName,
        contactEmail: order.contactEmail ?? undefined,
        contactPhone: order.contactPhone ?? undefined,
        sport: order.sport ?? undefined,
        jerseyStyle: order.jerseyStyle ?? undefined,
        jerseyMaterial: order.jerseyMaterial ?? undefined,
        requiresNames: order.requiresNames,
        namePlacement: order.namePlacement,
        items: order.items ?? ["jersey"],
        localPickup,
        requestedInHandAt: order.requestedInHandAt ?? design?.neededBy,
        promisedInHandAt: order.promisedInHandAt,
        designImages: design ? approvedMockupImages(design) : undefined,
        designProofs: design ? designProofs : order.approvedDesignUrl ? [{ image: order.approvedDesignUrl, label: "Staff-recorded approved design" }] : undefined,
        whiteLabel: order.whiteLabel,
        roster: roster.map((r) => ({
          name: r.playerName ?? undefined,
          number: r.playerNumber ?? undefined,
          size: r.size ?? undefined,
          sizes: r.sizes ?? undefined,
          design: r.design ?? undefined,
          notes: r.notes ?? undefined,
          quantity: r.quantity,
        })),
      },
      { designThreadId: discordThreadId },
    );
    // If this team order is linked to a design request, flip the design to
    // "ordered" so the funnel reflects the linked outcome.
    if (order.designRequestId) {
      try { await markOrdered(order.designRequestId); } catch (e) { console.error("markOrdered failed:", e); }
    }

    scheduleDiscordThreadSummaryRefresh(discordThreadId);
    // Roster in → deposit invoice goes out by itself (print-file QA comes
    // after; production only starts once the deposit is paid).
    waitUntil(autoInvoiceOnSubmit(order.id));
    return NextResponse.json({ ok: true, reference: order.reference });
  } catch (e) {
    console.error("submitTeamOrder failed:", e);
    return NextResponse.json({ error: "Could not submit order" }, { status: 500 });
  }
}

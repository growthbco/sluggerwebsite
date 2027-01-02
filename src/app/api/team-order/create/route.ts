import { artworkReviewMode } from "@/lib/artwork-review";
import { NextResponse } from "next/server";
import { approvedJerseyIssue, approvedJerseyKey, isReversibleBasketball } from "@/lib/design-jersey";
import { customerServiceLocked } from "@/lib/customer-production-service";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { createTeamOrder, getByDesignRequestId } from "@/lib/team-orders";
import { getByStatusToken, findActiveDesignByEmail } from "@/lib/design-requests";
import { resolveJerseyMaterial } from "@/lib/order-items";
import { scheduleDiscordOrderSummaryRefresh } from "@/lib/discord-project-summary";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!dbEnabled()) {
    return NextResponse.json(
      { error: "Self-entry links need the database configured (DATABASE_URL)." },
      { status: 503 },
    );
  }

  let body: { teamName?: string; contactName?: string; contactEmail?: string; contactPhone?: string; smsConsent?: boolean; sport?: string; jerseyStyle?: string; jerseyMaterial?: string; items?: string[]; designToken?: string; rushShipping?: boolean; localPickup?: boolean };
  try {
    body = await req.json();
    if (body.rushShipping != null && typeof body.rushShipping !== "boolean") return NextResponse.json({ error: "Choose Standard or Rush." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  // If a designToken is attached, the team/contact identity MUST come from the
  // design - the link between approved design → team order is the source of
  // truth for which uniform belongs to which team.
  let teamName = body.teamName;
  let contactName = body.contactName;
  let contactEmail = body.contactEmail;
  let contactPhone = body.contactPhone;
  let sport = body.sport;
  let approvedStyle: string | null = null;
  let designRequestId: string | undefined;
  let discordThreadId: string | undefined;
  let rushFromDesign = false;
  let whiteLabelFromDesign = false;
  let trustedDesignToken = false;
  if (body.designToken) {
    const design = await getByStatusToken(body.designToken);
    if (design && artworkReviewMode(design)) return NextResponse.json({ error: "This link is for artwork review only. Contact us to confirm your order." }, { status: 409 });
    if (design && design.status !== "cancelled") {
      trustedDesignToken = true;
      designRequestId = design.id;
      discordThreadId = design.discordThreadId ?? undefined;
      rushFromDesign = Boolean(design.rush);
      whiteLabelFromDesign = Boolean(design.whiteLabel);
      sport = design.sport ?? sport;
      if (isReversibleBasketball(design.jerseyStyle)) approvedStyle = design.jerseyStyle;
      if (design.status === "approved" || design.status === "ordered") {
        approvedStyle = design.jerseyStyle;
        teamName = design.teamName;
        contactName = design.contactName;
        contactEmail = design.contactEmail;
        contactPhone = design.contactPhone ?? undefined;
      }
    }
  }
  // Safety net: no design link, but this email has exactly one active design
  // request - attach the order to it so roster notifications land in that
  // design's Discord thread instead of spawning a disconnected one.
  if (!designRequestId && !body.designToken && body.contactEmail) {
    const design = await findActiveDesignByEmail(body.contactEmail);
    if (design && artworkReviewMode(design)) return NextResponse.json({ error: "This link is for artwork review only. Contact us to confirm your order." }, { status: 409 });
    if (design) {
      if (design.status === "approved" || design.status === "ordered" || isReversibleBasketball(design.jerseyStyle)) approvedStyle = design.jerseyStyle;
      designRequestId = design.id;
      discordThreadId = design.discordThreadId ?? undefined;
      rushFromDesign = Boolean(design.rush);
      whiteLabelFromDesign = Boolean(design.whiteLabel);
      sport = design.sport ?? sport;
    }
  }

  if (!teamName || !contactName || !contactEmail) {
    return NextResponse.json({ error: "Team name, your name, and email are required." }, { status: 400 });
  }
  if (approvedStyle && approvedJerseyKey(approvedStyle)) {
    const issue = approvedJerseyIssue(approvedStyle, body);
    if (issue) return NextResponse.json({ error: issue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 409 });
    body.jerseyStyle = approvedStyle;
  }

  // Don't spawn a duplicate job: if this design already has an OPEN, unpaid order,
  // hand back THAT order's links instead of starting a second one. A brand new TO
  // is only right once the prior job is in production, shipped, or paid.
  if (designRequestId) {
    const existing = await getByDesignRequestId(designRequestId);
    const OPEN_UNPAID = ["draft", "collecting", "submitted", "quoted"];
    if (existing && OPEN_UNPAID.includes(existing.status) && !existing.depositPaidAt && !existing.invoicePaidAt) {
      const selectedMaterial = resolveJerseyMaterial(body.jerseyMaterial, body.jerseyStyle, sport);
      if (customerServiceLocked(existing)) return NextResponse.json({ error: "This order already has a quote or timeline. Continue from its existing order page." }, { status: 409 });
      if (trustedDesignToken) {
        const [updated] = await getDb()
          .update(teamOrders)
          .set({
            sport: sport ?? existing.sport,
            jerseyStyle: body.jerseyStyle ?? existing.jerseyStyle,
            jerseyMaterial: selectedMaterial ?? existing.jerseyMaterial,
            items: body.items?.length ? body.items : existing.items,
            ...(typeof body.rushShipping === "boolean" ? { rushShipping: body.rushShipping, turnaroundTier: body.rushShipping ? "rush" : "standard" } : {}),
            localPickup: body.localPickup === true,
            updatedAt: new Date(),
          })
          .where(and(eq(teamOrders.id, existing.id), eq(teamOrders.whiteLabel, existing.whiteLabel),
            inArray(teamOrders.status, ["draft","collecting"]), isNull(teamOrders.depositPaidAt),
            isNull(teamOrders.invoicePaidAt), isNull(teamOrders.invoiceUrl),
            isNull(teamOrders.fullInvoiceUrl), isNull(teamOrders.balanceInvoiceUrl)))
          .returning({id:teamOrders.id});
        if (!updated) return NextResponse.json({error:"Order changed. Please reopen the current order."}, {status:409});
        if (typeof body.rushShipping === "boolean") scheduleDiscordOrderSummaryRefresh(existing.id);
      }
      const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
      return NextResponse.json({
        reference: existing.reference,
        shareUrl: `${SITE}/team-order/join/${existing.selfEntryToken}`,
        manageUrl: `${SITE}/team-order/manage/${existing.manageToken}`,
      });
    }
  }

  try {
    const { id, reference, selfEntryToken, manageToken } = await createTeamOrder({
      teamName,
      contactName,
      contactEmail,
      contactPhone,
      sport,
      jerseyStyle: body.jerseyStyle,
      jerseyMaterial: resolveJerseyMaterial(body.jerseyMaterial, body.jerseyStyle, sport),
      items: body.items,
      designRequestId,
      whiteLabel: whiteLabelFromDesign,
      discordThreadId,
      rushShipping: body.rushShipping ?? rushFromDesign,
      localPickup: body.localPickup === true,
      smsOptIn: body.smsConsent === true && Boolean(contactPhone),
    });
    if (discordThreadId) scheduleDiscordOrderSummaryRefresh(id);
    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    return NextResponse.json({
      reference,
      shareUrl: `${SITE}/team-order/join/${selfEntryToken}`,
      manageUrl: `${SITE}/team-order/manage/${manageToken}`,
    });
  } catch (e) {
    console.error("createTeamOrder failed:", e);
    return NextResponse.json({ error: "Could not create team order" }, { status: 500 });
  }
}

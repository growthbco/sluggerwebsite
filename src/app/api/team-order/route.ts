import { artworkReviewMode } from "@/lib/artwork-review";
import { approvedDesignColors, approvedDesignOptions } from "@/lib/approved-design-options";
import { approvedJerseyIssue, approvedJerseyKey } from "@/lib/design-jersey";
import { NextResponse } from "next/server";
import { customerServiceLocked } from "@/lib/customer-production-service";
import { waitUntil } from "@vercel/functions";
import { postTeamOrderToDiscord } from "@/lib/discord";
import { scheduleDiscordThreadSummaryRefresh } from "@/lib/discord-project-summary";
import { dbEnabled, getDb } from "@/db";
import { teamOrders } from "@/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getByStatusToken, findActiveDesignByEmail, markOrdered, approvedMockupImages } from "@/lib/design-requests";
import { createTeamOrder, importCoachRoster, submitTeamOrder, teamOrderDiscordHandoff } from "@/lib/team-orders";
import { autoInvoiceOnSubmit } from "@/lib/team-order-invoicing";
import { rosterRowIssue } from "@/lib/roster-validation";
import { usesTeamTotals, resolveJerseyMaterial } from "@/lib/order-items";
import { computeTeamOrderQuote } from "@/lib/team-order-pricing";
import { buildCustomerOrderSpec } from "@/lib/order-spec";

export const runtime = "nodejs";

type RosterRow = { name?: string; number?: string; size?: string; sizes?: Record<string, string>; design?: string; notes?: string; quantity?: number };

// Manual-roster team order submission (coach typed/imported the full roster).
// Persists to the DB first - Discord is a notification, not the datastore.
export async function POST(req: Request) {
  let body: {
    teamName?: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    smsConsent?: boolean;
    sport?: string;
    jerseyStyle?: string;
    jerseyMaterial?: string;
    items?: string[];
    roster?: RosterRow[];
    designToken?: string;
    deliveryTermsAccepted?: boolean;
    specConfirmed?: boolean;
    reviewedWhiteLabel?: boolean;
    reviewedTotalCents?: number;
    rushShipping?: boolean; localPickup?: boolean;
  };
  try {
    body = await req.json();
    if (body.rushShipping != null && typeof body.rushShipping !== "boolean") return NextResponse.json({ error: "Choose Standard or Rush." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const roster = (Array.isArray(body.roster) ? body.roster : []).filter(
    (r) => r && (r.name || r.number || r.size || (r.sizes && Object.values(r.sizes).some(Boolean))),
  );

  // If a designToken is attached, the team/contact identity MUST come from the
  // design - the customer can't rename their team mid-funnel or break the link
  // between approved design → team order → print-file QA.
  let teamName = body.teamName;
  let contactName = body.contactName;
  let contactEmail = body.contactEmail;
  let contactPhone = body.contactPhone;
  let design: Awaited<ReturnType<typeof getByStatusToken>> | null = null;
  if (body.designToken && dbEnabled()) {
    design = await getByStatusToken(body.designToken);
    if (design?.status === "cancelled") design = null;
    // Identity-lock only once the proof is approved; before that the design's
    // own details may still be in flux, but the LINK stays either way so the
    // roster lands in the design's Discord thread.
    if (design && (design.status === "approved" || design.status === "ordered")) {
      teamName = design.teamName;
      contactName = design.contactName;
      contactEmail = design.contactEmail;
      contactPhone = design.contactPhone ?? undefined;
    }
  }
  // Safety net: coaches routinely skip their design link and fill this form by
  // hand. If their email has exactly one active design request, attach the
  // order to it so the roster posts into that design's existing thread instead
  // of spawning a disconnected one. Identity is NOT overridden here.
  if (!design && !body.designToken && body.contactEmail && dbEnabled()) {
    design = await findActiveDesignByEmail(body.contactEmail);
  }

  if (design && artworkReviewMode(design)) return NextResponse.json({ error: "This link is for artwork review only. Contact us to confirm your order." }, { status: 409 });
  if (!teamName || !contactName || !contactEmail) {
    return NextResponse.json({ error: "Team name, contact name, and email are required." }, { status: 400 });
  }
  if (body.deliveryTermsAccepted !== true) {
    return NextResponse.json({ error: "Please accept the delivery and carrier-delay policy before submitting." }, { status: 400 });
  }
  if (body.specConfirmed !== true) {
    return NextResponse.json({ error: "Please confirm the order specification before submitting." }, { status: 400 });
  }
  if (roster.length === 0) {
    return NextResponse.json({ error: "Add at least one player to the roster." }, { status: 400 });
  }
  if (!dbEnabled()) {
    return NextResponse.json({ error: "Ordering isn't configured yet." }, { status: 503 });
  }

  // A roster can be prepared before artwork is ready, but it cannot become a
  // real submitted order until an approved mockup is attached. Keep this check
  // server-side so a stale page or direct API call cannot bypass the rule.
  const designOptions = design ? approvedDesignOptions(approvedMockupImages(design), design.proofLabels) : [];
  const hasApprovedDesign = Boolean(
    design &&
      (design.status === "approved" || design.status === "ordered") &&
      designOptions.length,
  );
  if (!hasApprovedDesign) {
    return NextResponse.json(
      {
        code: "DESIGN_REQUIRED",
        error: "An approved design is required before you can submit this order. Start or finish your free design first.",
      },
      { status: 409 },
    );
  }

  if (design?.jerseyStyle && approvedJerseyKey(design.jerseyStyle)) {
    const issue = approvedJerseyIssue(design.jerseyStyle, body);
    if (issue) return NextResponse.json({ error: issue, code: "GARMENT_REVIEW_REQUIRED" }, { status: 409 });
    body.jerseyStyle = design.jerseyStyle;
  }
  const items = body.items?.length ? body.items : ["jersey"];
  const selectedMaterial = resolveJerseyMaterial(
    body.jerseyMaterial,
    body.jerseyStyle,
    design?.sport ?? body.sport,
  );
  if (items.includes("jersey") && !selectedMaterial) {
    return NextResponse.json({ error: "Choose and confirm the jersey material before submitting." }, { status: 400 });
  }
  if (roster.length > 200) return NextResponse.json({ error: "Orders over 200 rows need separate roster uploads on your design approval page." }, { status: 400 });
  for (const [index, row] of roster.entries()) {
    // Hats, beanies, socks and belts are separate bulk-size lines in this form.
    const sized = Object.keys(row.sizes ?? {}).filter(k => row.sizes?.[k]);
    const bulk = sized.length > 0 && sized.every(usesTeamTotals);
    const issue = rosterRowIssue(row, bulk ? sized.filter(k => items.includes(k)) : items, design?.sport ?? body.sport, bulk ? [] : designOptions, body.jerseyStyle);
    if (issue) return NextResponse.json({ error: `Row ${index + 1} — ${issue}` }, { status: 400 });
  }

  try {
    // 1. Persist: order + roster rows, then lock it as submitted.
    // ONE roster per open job: a second submission for a design that already has
    // an OPEN, unpaid order (a coach adding themselves, a re-entered failed
    // submit, a single extra jersey) must add to THAT order, not spawn a second
    // job. A NEW order is only correct once the prior job is in production,
    // shipped, or paid - i.e. a genuine new batch. Anything before that
    // (draft/collecting/submitted/quoted, unpaid) reuses the current TO.
    const OPEN_UNPAID = ["draft", "collecting", "submitted", "quoted"];
    const { getByDesignRequestId } = await import("@/lib/team-orders");
    const existing = design ? await getByDesignRequestId(design.id) : null;
    const reuse =
      existing && OPEN_UNPAID.includes(existing.status) && !existing.depositPaidAt && !existing.invoicePaidAt
        ? existing
        : null;
    // The approval flow may have already provisioned a draft with a default
    // material. When the customer later chooses Dry-Fit on the actual order
    // form, carry that choice onto the reused record instead of silently
    // keeping the earlier Mesh default.
    if (reuse && customerServiceLocked(reuse)) return NextResponse.json({ error: "This order already has a quote or timeline. Continue from its existing order page." }, { status: 409 });
    // Only a prior design approval (or a staff decision) can authorize a fee.
    // A typed email match alone must never silently add a charge.
    const removal = Boolean(reuse?.whiteLabel ?? design?.whiteLabel);
    const reviewError = () => NextResponse.json({
      error: "Please reopen your approval link and review your current roster and branding fee before submitting.",
    }, { status: 409 });
    if ((body.reviewedWhiteLabel ?? false) !== removal || (removal && !body.designToken)) return reviewError();
    if (removal) {
      // The standalone form cannot display rows already saved in the linked
      // roster. Their quantity changes the per-order minimum. Use the hub.
      if (reuse && (await (await import("@/lib/team-orders")).getRoster(reuse.id)).length) return reviewError();
      const preview = computeTeamOrderQuote({
        ...reuse, items, whiteLabel: true,
        jerseyStyle: body.jerseyStyle ?? reuse?.jerseyStyle,
        jerseyMaterial: selectedMaterial ?? reuse?.jerseyMaterial,
        rushShipping: body.rushShipping ?? reuse?.rushShipping ?? design?.rush ?? false,
      }, roster);
      if (preview.totalCents !== body.reviewedTotalCents) return reviewError();
    }
    if (reuse && body.designToken && design) {
      const [updated] = await getDb()
        .update(teamOrders)
        .set({
          sport: design.sport ?? body.sport ?? reuse.sport,
          jerseyStyle: body.jerseyStyle ?? reuse.jerseyStyle,
          jerseyMaterial: selectedMaterial ?? reuse.jerseyMaterial,
          items,
          ...(typeof body.rushShipping === "boolean" ? { rushShipping: body.rushShipping, turnaroundTier: body.rushShipping ? "rush" : "standard" } : {}),
          localPickup: body.localPickup === true,
          updatedAt: new Date(),
        })
        .where(and(eq(teamOrders.id, reuse.id), eq(teamOrders.whiteLabel, removal),
          inArray(teamOrders.status, ["draft","collecting"]), isNull(teamOrders.depositPaidAt),
          isNull(teamOrders.invoicePaidAt), isNull(teamOrders.invoiceUrl),
          isNull(teamOrders.fullInvoiceUrl), isNull(teamOrders.balanceInvoiceUrl)))
        .returning({id:teamOrders.id});
      if (!updated) return reviewError();
    }
    const created = reuse
      ? { id: reuse.id, reference: reuse.reference, selfEntryToken: reuse.selfEntryToken!, manageToken: reuse.manageToken! }
      : await createTeamOrder({
          teamName,
          contactName,
          contactEmail,
          contactPhone,
          sport: design?.sport ?? body.sport,
          jerseyStyle: body.jerseyStyle,
          jerseyMaterial: selectedMaterial,
          items,
          designRequestId: design?.id,
          approvedDesignUrl: designOptions[0]?.image,
          whiteLabel: Boolean(design?.whiteLabel),
          discordThreadId: design?.discordThreadId ?? undefined,
          rushShipping: body.rushShipping ?? design?.rush ?? false,
          localPickup: body.localPickup === true,
          smsOptIn: (body.smsConsent === true && Boolean(contactPhone)) || Boolean(design?.smsOptInAt),
        });
    const added = await importCoachRoster(created.id, roster.map(r => ({
      playerName: r.name, playerNumber: r.number, size: r.size,
      sizes: r.sizes, design: r.design, notes: r.notes, quantity: r.quantity,
    })), "coach", removal);
    if (!added) return NextResponse.json({ error: "The order has changed. Refresh and check the roster before continuing." }, { status: 409 });
    const persistedRoster = await (await import("@/lib/team-orders")).getRoster(created.id);
    const [persistedOrder] = await getDb().select().from(teamOrders).where(eq(teamOrders.id, created.id)).limit(1);
    if (!persistedOrder) throw new Error("Order disappeared before submission");
    const spec = buildCustomerOrderSpec(
      persistedOrder,
      persistedRoster,
      design
        ? {
            neededBy: design.neededBy,
            colors: approvedDesignColors(design, designOptions),
            designs: designOptions,
          }
        : null,
      computeTeamOrderQuote(persistedOrder, persistedRoster),
    );
    if (persistedOrder.whiteLabel !== removal || (removal && spec.merchandiseSubtotalCents !== body.reviewedTotalCents)) return reviewError();
    await submitTeamOrder(created.id, new Date(), spec, persistedOrder.rushShipping, {
      namePlacement: persistedOrder.namePlacement,
      requiresNames: persistedOrder.requiresNames,
    }, removal);
    // Auto-invoice ONLY when the submitter proved they own this funnel by
    // presenting a valid design token. This endpoint is public and takes an
    // attacker-controlled teamName / email / phone; without the proof, auto-
    // sending a branded invoice email + an SMS from our A2P number to those
    // contacts would be a phishing relay. Tokenless/email-matched submissions
    // wait for a staff click ("Send invoice") instead.
    if (body.designToken && design) {
      // Reused orders here are unquoted drafts (customerServiceLocked above).
      // Give both paths the same review checks and staff notification on hold.
      waitUntil(autoInvoiceOnSubmit(created.id));
    }
    // First-touch attribution: where this coach originally came from.
    try {
      const { attributionFromCookie } = await import("@/lib/attribution");
      const source = await attributionFromCookie();
      if (source) {
        const { getDb } = await import("@/db");
        const { teamOrders } = await import("@/db/schema");
        const { eq } = await import("drizzle-orm");
        await getDb().update(teamOrders).set({ source }).where(eq(teamOrders.id, created.id));
      }
    } catch (e) { console.error("attribution stamp failed:", e); }
    if (design) {
      try {
        await markOrdered(design.id);
      } catch (e) {
        console.error("markOrdered failed:", e);
      }
    }

    // 2. Notify (never the source of truth). Linked orders post into the
    // design's existing thread so the whole project stays in one place.
    const { discordThreadId, designerSchedule } = await teamOrderDiscordHandoff(created.id);
    const posted = await postTeamOrderToDiscord(
      {
        designerSchedule,
        reference: created.reference,
      teamName,
      contactName,
      contactEmail,
      contactPhone,
      sport: design?.sport ?? body.sport,
      jerseyStyle: body.jerseyStyle,
      jerseyMaterial: selectedMaterial ?? reuse?.jerseyMaterial ?? undefined,
      requiresNames: persistedOrder.requiresNames,
      namePlacement: persistedOrder.namePlacement,
      items,
      whiteLabel: persistedOrder.whiteLabel,
      localPickup: persistedOrder.localPickup,
      requestedInHandAt: persistedOrder.requestedInHandAt ?? design?.neededBy,
      promisedInHandAt: persistedOrder.promisedInHandAt,
      designImages: design ? approvedMockupImages(design) : undefined,
      designProofs: design ? designOptions : undefined,
        roster: persistedRoster.map((r) => ({
          name: r.playerName ?? undefined,
          number: r.playerNumber ?? undefined,
          size: r.sizes?.jersey ?? r.size ?? undefined,
          sizes: r.sizes ?? undefined,
          design: r.design ?? undefined,
          notes: r.notes ?? undefined,
          quantity: r.quantity,
        })),
        manageUrl: design?.manageToken
          ? `${process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com"}/design/manage/${design.manageToken}`
          : `${process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com"}/team-order/manage/${created.manageToken}`,
      },
      { designThreadId: discordThreadId },
    );

    scheduleDiscordThreadSummaryRefresh(discordThreadId);

    const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    return NextResponse.json({
      ok: true,
      reference: created.reference,
      manageUrl: `${SITE}/team-order/manage/${created.manageToken}`,
      notified: posted,
    });
  } catch (e) {
    console.error("team order create failed:", e);
    return NextResponse.json(
      { error: "Could not save your order - please try again or text us at (352) 414-7270." },
      { status: 500 },
    );
  }
}

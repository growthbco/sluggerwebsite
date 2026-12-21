import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { teamOrders as o, designRequests as d } from "@/db/schema";
import { buildDeliveryTimeline, type DeliveryTier } from "./delivery-timeline";
import { approvedMockupImages } from "./design-requests";
import { editableStage } from "./team-order-stage";

// Only staff views with financial access use these summaries. Return the
// selected artwork and timeline, never the original files or access tokens.
export async function workspaceOrders(filter?: {order: string} | {design: string}) {
  const rows = await getDb().select({
    id:o.id, reference:o.reference, team:o.teamName, contact:o.contactName,
    status:o.status, design:o.designRequestId, artwork:o.approvedDesignUrl,
    approvedDesignUrl:d.approvedDesignUrl, approvedDesignUrls:d.approvedDesignUrls,
    supersededProofUrls:d.supersededProofUrls, proofReviewUrls:d.proofReviewUrls,
    inspirationImages:d.inspirationImages, approvedAt:d.approvedAt, neededBy:d.neededBy,
    rush:o.rushShipping, quote:o.quotedTotalCents, tier:o.turnaroundTier,
    submitted:o.submittedAt, started:o.timelineStartAt, pickup:o.localPickup,
    deposit:o.depositCents, deposited:o.depositPaidAt, paid:o.invoicePaidAt,
    created:o.createdAt, shipped:o.shippedAt, delivered:o.deliveredAt, promised:o.promisedInHandAt,
    requested:o.requestedInHandAt,
  }).from(o).leftJoin(d, eq(o.designRequestId,d.id))
    .where(and(isNull(o.archivedAt), filter && ("order" in filter ? eq(o.id,filter.order) : eq(o.designRequestId,filter.design))))
    .orderBy(desc(o.createdAt));

  return rows.map(row => {
    const {id, reference, team, contact, status, design, created, shipped, paid, deposited,
      deposit, quote, promised, submitted} = row;
    const requested = row.requested ?? row.neededBy;
    const timeline = buildDeliveryTimeline({
      approvedAt: row.approvedAt ?? (row.artwork ? submitted : null),
      rosterSubmittedAt: submitted ?? deposited,
      depositPaidAt: deposited ?? paid,
      timelineStartAt: row.started,
      fallbackStartAt: ["in_production","paid","shipped"].includes(status) ? (deposited ?? paid ?? created) : null,
      requestedInHandAt: requested, promisedInHandAt: promised,
      tier: row.tier as DeliveryTier | null, rush: row.rush, localPickup: row.pickup,
    });
    const approved = approvedMockupImages(row);
    const orderImage = row.artwork && !row.supersededProofUrls?.includes(row.artwork) ? row.artwork : null;
    const artwork = orderImage || approved[0] || null;
    const closed = Boolean(shipped) || status === "cancelled" || status === "shipped";
    const warning = closed || ["on_track","no_date"].includes(timeline.risk) ? null : timeline.riskLabel;
    return {
      id, reference, team, contact, status, design, quote, deposit, artwork, warning,
      editableStage: editableStage({ status, invoicePaidAt: paid, shippedAt: shipped, deliveredAt: row.delivered, archivedAt: null }),
      tier: timeline.tier, rush: timeline.tier !== "standard", closed,
      approvedCount: approved.length || (artwork ? 1 : 0),
      created:created.toISOString(), shipped:shipped?.toISOString(), paid:paid?.toISOString(),
      deposited:deposited?.toISOString(), promised:promised?.toISOString(), requested:requested?.toISOString(),
    };
  });
}
export type WorkspaceOrder = Awaited<ReturnType<typeof workspaceOrders>>[number];

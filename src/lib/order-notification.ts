import { getDb } from "@/db";
import { crmActivity, type designRequests, type teamOrders } from "@/db/schema";
import { buildDeliveryTimeline, type DeliveryTier } from "./delivery-timeline";
import { customerProofs } from "./design-requests";
import { emailPaymentReceived, emailProofReady } from "./email";
import { customerRosterLockMessage } from "./team-orders";

type Order = typeof teamOrders.$inferSelect;
type Design = typeof designRequests.$inferSelect;
type Stage = "deposit" | "balance" | "full";
type NotificationDetail =
  | { designRequestId: string; proofAt: string }
  | { teamOrderId: string; stage: Stage; paidAt: string };
type ReceiptOrder = Pick<Order,
  "contactEmail" | "teamName" | "reference" | "manageToken" | "submittedAt" | "depositPaidAt" |
  "invoicePaidAt" | "timelineStartAt" | "requestedInHandAt" | "promisedInHandAt" | "turnaroundTier" |
  "rushShipping" | "localPickup">;

const site = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";

// Record only the exact saved version and transport outcome. Approval, payment
// and provider acceptance are distinct events. Never save a bearer URL here.
export async function recordNotificationEmail(
  email: string, accepted: boolean, detail: NotificationDetail,
  db?: Pick<ReturnType<typeof getDb>, "insert">,
) {
  try {
    const proof = "designRequestId" in detail;
    await (db ?? getDb()).insert(crmActivity).values({
      email: email.trim().toLowerCase(),
      actor: proof ? "Proofs" : "Payments",
      action: proof
        ? accepted ? "Proof email accepted" : "Proof email unconfirmed"
        : accepted ? "Receipt email accepted" : "Receipt email unconfirmed",
      detail: proof
        ? { designRequestId: detail.designRequestId, proofAt: detail.proofAt }
        : { teamOrderId: detail.teamOrderId, stage: detail.stage, paidAt: detail.paidAt },
    });
  } catch {
    // A logging failure must not cause a second payment or notification.
    console.error("Could not save order notification outcome");
  }
}

export async function sendReceiptEmail(order: ReceiptOrder, design: Design | null, stage: Stage) {
  const timeline = buildDeliveryTimeline({
    approvedAt: design?.approvedAt,
    rosterSubmittedAt: order.submittedAt,
    depositPaidAt: order.depositPaidAt ?? order.invoicePaidAt,
    timelineStartAt: order.timelineStartAt,
    fallbackStartAt: order.depositPaidAt ?? order.invoicePaidAt,
    requestedInHandAt: order.requestedInHandAt ?? design?.neededBy,
    promisedInHandAt: order.promisedInHandAt,
    tier: (order.turnaroundTier as DeliveryTier | null) ?? undefined,
    rush: order.rushShipping,
    localPickup: order.localPickup,
  });
  return emailPaymentReceived({
    to: order.contactEmail,
    teamName: order.teamName,
    reference: order.reference,
    stage: stage === "deposit" ? "deposit" : "balance",
    timeline,
    localPickup: order.localPickup,
    manageUrl: order.manageToken ? `${site}/team-order/manage/${order.manageToken}` : `${site}/portal`,
  });
}

export function notificationCurrent(
  order: Order, design: Design | null, action: string, detail: Record<string, unknown>,
): boolean {
  if (order.archivedAt || order.status === "cancelled") return false;
  if (action === "Proof email unconfirmed") {
    if (!design || design.archivedAt || design.status !== "proof_sent" || !design.statusToken ||
      !design.contactEmail.trim() || order.designRequestId !== design.id || detail.designRequestId !== design.id ||
      !design.proofSentAt || detail.proofAt !== design.proofSentAt.toISOString() ||
      order.shippedAt || customerRosterLockMessage(order)) return false;
    const approved = new Set([design.approvedDesignUrl, ...(design.approvedDesignUrls ?? [])]);
    return customerProofs(design).current.some(url => !approved.has(url));
  }
  if (action !== "Receipt email unconfirmed" || detail.teamOrderId !== order.id || !order.contactEmail.trim()) return false;
  if (detail.stage === "deposit") {
    return !!order.depositPaidAt && !order.invoicePaidAt && order.status !== "paid" &&
      detail.paidAt === order.depositPaidAt.toISOString();
  }
  if (!order.invoicePaidAt || detail.paidAt !== order.invoicePaidAt.toISOString()) return false;
  // Pay-in-full writes both timestamps in one update. Legacy balance links
  // can lack an earlier deposit, but still have a final payment timestamp.
  if (detail.stage === "full") return order.depositPaidAt?.getTime() === order.invoicePaidAt.getTime();
  return detail.stage === "balance" && (!order.depositPaidAt || order.depositPaidAt < order.invoicePaidAt);
}

// Caller owns authorization, recipient verification and a single-use claim.
// Do not replay the proof upload, payment, Discord, or SMS workflows.
export async function retryNotificationEmail(
  order: Order, design: Design | null, action: string, detail: Record<string, unknown>,
): Promise<boolean> {
  if (!notificationCurrent(order, design, action, detail)) return false;
  if (action === "Proof email unconfirmed" && design) {
    return emailProofReady({
      to: design.contactEmail,
      teamName: design.teamName,
      reference: design.reference,
      statusUrl: `${site}/design/status/${design.statusToken}`,
    });
  }
  return sendReceiptEmail(order, design, detail.stage as Stage);
}

// A multi-post Discord handoff can succeed only in part. Track that separately
// from a pinned summary and never retry the entire payment or roster sequence.
export async function trackDiscordHandoff(
  order: Pick<Order, "id" | "contactEmail">, stage: Stage, post: () => Promise<boolean>,
  db?: Pick<ReturnType<typeof getDb>, "insert">,
) {
  let posted = false;
  try { posted = await post(); }
  catch { console.error("Could not confirm Discord handoff", order.id); }
  try {
    await (db ?? getDb()).insert(crmActivity).values({
      email: order.contactEmail.trim().toLowerCase(), actor: "Payments",
      action: posted ? "Discord handoff posted" : "Discord handoff unconfirmed",
      detail: { teamOrderId: order.id, stage },
    });
  } catch { console.error("Could not record handoff outcome", order.id); }
}

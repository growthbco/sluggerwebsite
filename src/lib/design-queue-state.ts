import { proofFollowUpState } from "./proof-follow-up-policy";

type QueueOrder = {
  status: string;
  archivedAt: Date | null;
  funded: boolean;
  hasRoster: boolean;
};

// Keep the newest order within a stage, but never let an empty duplicate
// draft take precedence over a submitted, funded or populated order.
function orderPriority(order: QueueOrder) {
  if (order.archivedAt) return -2;
  if (order.status === "cancelled") return -1;
  if (order.funded || ["paid", "in_production", "shipped"].includes(order.status)) return 4;
  if (["submitted", "quoted"].includes(order.status)) return 3;
  return order.hasRoster ? 2 : 1;
}

export function queueOrders<T extends QueueOrder & { designRequestId: string | null }>(orders: T[]) {
  const byDesign = new Map<string, T>();
  for (const order of orders) {
    if (!order.designRequestId) continue;
    const current = byDesign.get(order.designRequestId);
    if (!current || orderPriority(order) > orderPriority(current)) byDesign.set(order.designRequestId, order);
  }
  return byDesign;
}

type Design = {
  id: string;
  status: string;
  archivedAt: Date | null;
  approvedAt: Date | null;
  proofSentAt: Date | null;
  followUpsSent?: number | null;
  lastFollowUpAt?: Date | null;
  followUpSnoozedUntil?: Date | null;
  followedUpAt: Date | null;
  lastMessage?: { from?: string; at?: string } | null;
};

export type Review = "empty_roster" | "missing_order" | "reply_hold" | "check_replies" | "check_email";

export function queueReview(design: Design, order: QueueOrder | undefined, protectedIds: Set<string> | null, now = new Date()): Review | null {
  if (design.archivedAt) return null;
  if (design.status === "proof_sent") {
    if (order && (order.funded || order.archivedAt || !["draft", "collecting"].includes(order.status))) return null;
    if (!protectedIds) return "check_replies";
    if (protectedIds.has(design.id)) return "reply_hold";
    const state = proofFollowUpState({
      ...design,
      lastMessageAt: design.lastMessage?.at,
      lastMessageFrom: design.lastMessage?.from,
    }, now);
    return state === "closeout_due" ? "check_email" : null;
  }
  if (design.status !== "approved" && design.status !== "ordered") return null;
  // A cancelled or archived order is intentional, not a missing order.
  if (!order) return design.status === "approved" ? "missing_order" : null;
  if (order.archivedAt || order.funded || order.hasRoster) return null;
  return ["draft", "collecting"].includes(order.status) ? "empty_roster" : null;
}

// An old staff mark from before approval or the latest proof should not hide
// a new task. Clearing the queue flag never changes reminder eligibility.
export function reviewPending(design: Design, review: Review | null) {
  if (!review || review === "check_replies") return false;
  // A historical follow-up is not confirmation that staff checked the inbox.
  if (review === "check_email") return true;
  const since = design.status === "proof_sent" ? design.proofSentAt : design.approvedAt;
  const reply = design.lastMessage?.from === "client" && design.lastMessage.at;
  return !design.followedUpAt || !!(since && since > design.followedUpAt) ||
    !!(reply && Date.parse(reply) > design.followedUpAt.getTime());
}

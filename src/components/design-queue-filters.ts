import type { Review } from "@/lib/design-queue-state";

export type DesignQueueGroup = "active" | "review" | "completed";
export const QUEUES = {
  active: "Active", action: "Needs action", review: "Inactive review", completed: "Completed", all: "All",
  design: "In design", waiting: "Waiting", ready: "Approved", ordered: "Ordered / cancelled",
  overdue: "Past in-hand date", soon: "Due within 7 days", email: "Email review", archived: "Archived",
};
export type QueueKey = keyof typeof QUEUES;

type QueueItem = {
  queueGroup?: DesignQueueGroup;
  archivedAt: string | null;
  needsAction: boolean;
  review: Review | null;
  status: string;
  followedUpAt: string | null;
};

export function queueFor(item: QueueItem) {
  if (item.archivedAt) return "archived";
  if (item.needsAction) return "action";
  if (item.review) return "waiting";
  if (item.status === "in_design") return "design";
  if (item.status === "proof_sent") return "waiting";
  if (item.status === "approved") return "ready";
  if (item.status === "ordered" || item.status === "cancelled") return "ordered";
  return item.followedUpAt ? "waiting" : "action";
}

// Stage and staff tasks are independent of the server's activity grouping.
// In particular, a quiet roster can still need attention. An order alone
// never verifies completion, and missing activity data stays visible.
export function queueFilters(item: QueueItem, deadline: "normal" | "soon" | "overdue") {
  const stage = queueFor(item);
  const filters = new Set<QueueKey>([stage]);
  if (stage === "archived") return filters;
  filters.add("all");
  filters.add(item.queueGroup ?? "active");
  if (item.review === "empty_roster" || item.review === "missing_order") filters.add("ready");
  if (item.review === "check_email") filters.add("email");
  if (deadline !== "normal") filters.add(deadline);
  return filters;
}

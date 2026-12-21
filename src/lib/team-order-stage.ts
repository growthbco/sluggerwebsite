import type { teamOrders } from "@/db/schema";

// These are operational queues for active, fully paid orders. Only payment
// and shipping workflows can record money or mark a handoff complete.
export const editableStages = ["paid", "in_production"] as const;
export type EditableStage = typeof editableStages[number];
export const stageNames = { paid: "Paid", in_production: "Production" } as const;

type Order = Pick<typeof teamOrders.$inferSelect, "status" | "invoicePaidAt" | "archivedAt" | "shippedAt" | "deliveredAt">;
export function editableStage(order: Order): EditableStage | null {
  if (!order.invoicePaidAt || order.shippedAt || order.deliveredAt || order.archivedAt) return null;
  return order.status === "paid" || order.status === "in_production" ? order.status : null;
}

import type { crmActivity, designRequests, teamOrders } from "@/db/schema";
import { notificationCurrent } from "./order-notification";

type Order = typeof teamOrders.$inferSelect;
type Design = typeof designRequests.$inferSelect;
type Event = Pick<typeof crmActivity.$inferSelect, "email" | "action" | "detail">;

// A retry sends the same kind of message to the original, still-current
// recipient. Do not accept any message text, destination or token from the UI.
export function retryTarget(order: Order, design: Design | null, event: Event) {
  const detail = (event.detail ?? {}) as Record<string, unknown>;
  const proof = event.action === "Proof email unconfirmed";
  if (!proof && event.action !== "Receipt email unconfirmed") return null;
  if (order.archivedAt || detail.retryClaim || (proof
    ? !design || order.designRequestId !== design.id || detail.designRequestId !== design.id
    : detail.teamOrderId !== order.id)) return null;
  const recipient = (proof ? design?.contactEmail : order.contactEmail)?.trim().toLowerCase();
  if (!recipient || recipient !== event.email.trim().toLowerCase() ||
    !notificationCurrent(order, design, event.action, detail)) return null;
  return { recipient, proof, detail };
}

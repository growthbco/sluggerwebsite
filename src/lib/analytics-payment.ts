import { createHash } from "node:crypto";

type PaidSession = {
  id: string;
  status: string | null;
  payment_status: string;
  livemode: boolean;
  amount_total: number | null;
  currency: string | null;
  metadata: Record<string, string> | null;
};

/** Only a pseudonymous transaction marker and payment totals leave the server. */
export function analyticsPayment(session: PaidSession) {
  const cents = session.amount_total;
  if (!session.livemode || session.status !== "complete" || session.payment_status !== "paid"
    || cents === null || !Number.isSafeInteger(cents) || cents <= 0 || session.currency !== "usd") return null;
  const m = session.metadata ?? {};
  const kind = m.orderType === "shop" || m.orderType === "team_store" || m.orderType === "store_order_add"
    ? m.orderType
    : ["team_order_invoice", "team_order_addon", "custom_invoice"].includes(m.kind) ? m.kind : null;
  if (!kind) return null;
  const stage = kind === "team_order_invoice" && ["deposit", "balance", "full"].includes(m.stage) ? m.stage : "full";
  return {
    transaction_id: createHash("sha256").update(session.id).digest("hex").slice(0, 32),
    value: cents / 100,
    currency: "USD",
    payment_stage: stage,
    order_type: kind,
  };
}

import { Suspense } from "react";
import { getDb } from "@/db";
import { loadOrderHistory, type HistoryInput } from "@/lib/order-history";
import { OrderHistoryList } from "./order-history-list";

export function AdminOrderHistory(props: HistoryInput) {
  return (
    <section id="order-history" aria-labelledby="order-history-title" className="bg-steel border border-line rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="order-history-title" className="display text-lg text-foreground">Order history</h2>
        <div className="flex flex-wrap gap-4 text-sm text-brand">
          {props.design && props.design.id === props.order.designRequestId && (
            <a className="hover:underline" href={`/admin/texts?open=${encodeURIComponent(props.design.id)}`}>Proof conversation ↗</a>
          )}
          {props.order.contactPhone && (
            <a className="hover:underline" href={`/admin/texts?to=${encodeURIComponent(props.order.contactPhone)}`}>All contact texts ↗</a>
          )}
        </div>
      </div>
      <Suspense fallback={<p role="status" className="mt-2 text-sm text-muted">Loading order history…</p>}>
        <HistoryData {...props} />
      </Suspense>
    </section>
  );
}

async function HistoryData(props: HistoryInput) {
  const history = await loadOrderHistory(getDb(), props);
  const { order, design } = props;
  const separateDesignId = design && order.designRequestId === design.id && order.discordThreadId &&
    design.discordThreadId && order.discordThreadId !== design.discordThreadId ? design.id : undefined;
  return <OrderHistoryList {...history} teamOrderId={order.id} separateDesignId={separateDesignId} />;
}

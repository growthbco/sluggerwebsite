"use client";

import { AdminProfitReview } from "@/components/admin-profit-review";
import type { ProfitReview } from "@/lib/team-order-profit";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function AdminMargin({
  teamOrderId, review, recordedCostCents,
}: {
  teamOrderId: string;
  review: ProfitReview;
  recordedCostCents: number | null;
}) {
  const { estimatedCostCents } = review;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [val, setVal] = useState(recordedCostCents != null ? (recordedCostCents / 100).toFixed(2) : "");
  const [error, setError] = useState("");

  const isRecorded = recordedCostCents != null;
  async function save(clear = false) {
    setBusy(true);
    setError("");
    try {
      let cents: number | null = null;
      if (!clear) {
        if (!/^\d+(?:\.\d{1,2})?$/.test(val.trim())) throw new Error("Enter a cost in dollars and cents");
        cents = Math.round(Number(val) * 100);
        if (Number.isNaN(cents) || cents < 0) throw new Error("Enter a dollar amount");
      }
      const res = await fetch("/api/admin/team-order/designer-cost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, cents }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Could not save");
      if (clear) setVal("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-line bg-steel p-4">
      <AdminProfitReview review={review} />
      <div className="mt-3 pt-3 border-t border-line/60 flex flex-wrap items-center gap-2">
        <label htmlFor="actual-designer-cost" className="text-xs display text-muted">Actual designer cost paid</label>
        <span className="text-muted">$</span>
        <input
          id="actual-designer-cost"
          value={val}
          onChange={(e) => setVal(e.target.value.replace(/[^0-9.]/g, ""))}
          placeholder={estimatedCostCents != null ? (estimatedCostCents / 100).toFixed(2) : "0.00"}
          inputMode="decimal"
          className="w-24 bg-ink border border-line px-2 py-1 text-sm text-foreground focus:border-brand focus:outline-none"
        />
        <button type="button" onClick={() => save(false)} disabled={busy} className="text-xs display bg-brand text-on-brand px-3 py-1.5 hover:bg-brand-dark disabled:opacity-50">
          {busy ? "…" : "Save"}
        </button>
        {isRecorded && (
          <button type="button" onClick={() => save(true)} disabled={busy} className="text-xs display text-muted border border-line px-3 py-1.5 hover:text-foreground disabled:opacity-50">
            Clear
          </button>
        )}
        {error && <span className="text-xs text-brand">{error}</span>}
      </div>
      {review.source === "CRM" && <p className="mt-2 text-xs text-muted">The customer ledger has a production cost. Edit it there to change the margin.</p>}
    </div>
  );
}

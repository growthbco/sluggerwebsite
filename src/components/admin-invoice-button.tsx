"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { InvoiceReview } from "@/lib/team-order-invoicing";
import { AdminProfitReview } from "@/components/admin-profit-review";

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function AdminInvoiceButton({
  teamOrderId, teamName, stage, resend, warnPrintFile, localPickup, rushShipping,
}: {
  teamOrderId: string;
  teamName: string;
  dueCents: number;
  stage: "deposit" | "balance";
  resend?: boolean;
  warnPrintFile?: boolean;
  localPickup?: boolean;
  rushShipping?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const [review, setReview] = useState<InvoiceReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [ship, setShip] = useState<"auto" | "pickup">(localPickup ? "pickup" : "auto");
  const [deliveryIssue, setDeliveryIssue] = useState(false);
  const label = stage === "balance" ? "final invoice" : rushShipping ? "pay-in-full invoice" : "50% deposit";
  const requiresNote = Boolean(review?.profit.warnings.length);
  const rush = review?.rush ?? rushShipping;

  async function fetchReview(choice: "auto" | "pickup") {
    const current = ++request.current;
    setReview(null);
    setReason("");
    setError("");
    setShip(choice);
    try {
      const res = await fetch("/api/admin/team-order/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, stage, ship: choice, preview: true }),
      });
      const data = await res.json();
      if (request.current !== current) return;
      if (!res.ok || !data.review) throw new Error(data.error || "Could not review pricing.");
      setReview(data.review);
    } catch (e) {
      if (request.current === current) setError((e as Error).message);
    }
  }

  function open() {
    dialog.current?.showModal();
    setDeliveryIssue(false);
    void fetchReview(localPickup ? "pickup" : "auto");
  }

  async function send() {
    if (!review || busy || (requiresNote && !reason.trim())) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/team-order/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, stage, ship, revision: review.revision, reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send invoice");
      if (data.emailed) dialog.current?.close();
      else setDeliveryIssue(true);
      router.refresh();
    } catch (e) {
      setReview(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={open} className="text-xs display text-foreground border border-brand/50 px-2.5 py-1 hover:bg-brand/10 whitespace-nowrap">
        {resend ? "Re-send" : "Send"} {label}
      </button>
      <dialog ref={dialog} aria-label={"Review invoice for " + teamName}
        onCancel={e => { if (busy) e.preventDefault(); }}
        onClose={() => { ++request.current; setReview(null); setReason(""); }}
        className="m-auto w-[min(36rem,95vw)] max-h-[92dvh] overflow-y-auto rounded-xl border border-line bg-ink p-0 text-left text-sm text-foreground whitespace-normal shadow-xl backdrop:bg-black/60">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-ink px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold break-words">{teamName}</h2>
            <p className="text-xs text-muted break-all">{review?.recipient ?? "Invoice review"}</p>
          </div>
          <button type="button" aria-label="Close invoice" onClick={() => dialog.current?.close()} disabled={busy}
            className="size-9 shrink-0 rounded-lg text-lg hover:bg-steel">✕</button>
        </header>
        {deliveryIssue ? <p className="p-5" role="alert">The invoice link was created, but email delivery is unconfirmed. Check the order history before sending again.</p> :
        <div className="space-y-4 p-4">
          {warnPrintFile && <p className="text-xs text-muted">Print file verification is pending. The deposit comes first.</p>}
          {stage === "balance" && !rush && <fieldset className="flex flex-wrap gap-2" disabled={busy}>
            <legend className="mb-2 font-semibold">Delivery</legend>
            {(["auto", "pickup"] as const).map(choice =>
              <button key={choice} type="button" aria-pressed={choice === ship} onClick={() => void fetchReview(choice)}
                className="rounded-md border border-line px-3 py-2 text-xs aria-pressed:border-brand aria-pressed:bg-brand/10">
                {choice === "pickup" ? "Free local pickup" : "Ship to customer"}
              </button>)}
          </fieldset>}
          {error ? <div role="alert" className="space-y-3">
            <p>{error}</p>
            <button type="button" onClick={() => void fetchReview(ship)} className="text-brand underline">Refresh review</button>
          </div> : !review ? <p role="status">Checking products, costs and invoice totals…</p> :
          <>
            <AdminProfitReview review={review.profit} />
            <section className="space-y-1 rounded-lg border border-line p-3 tabular-nums">
              <div className="flex justify-between"><span>{review.stage === "deposit" ? "50% deposit" : review.stage === "full" ? "Rush payment in full" : "Balance"}</span><span>{money(review.dueCents)}</span></div>
              {review.creditCents > 0 && <div className="flex justify-between"><span>Referral credit</span><span>−{money(review.creditCents)}</span></div>}
              <div className="flex justify-between"><span>{review.taxExempt ? "Tax exempt" : "Sales tax"}</span><span>{money(review.taxCents)}</span></div>
              <div className="flex justify-between"><span>Delivery</span><span>{review.rush ? "Included with Rush" : review.localPickup ? "Free pickup" : review.stage === "deposit" ? "On final payment" : money(review.shippingCents)}</span></div>
              <div className="flex justify-between border-t border-line pt-2 font-semibold"><span>Due now</span>
                <span>{money(review.dueCents + review.taxCents + review.shippingCents - review.creditCents)}</span></div>
              {review.fullPaymentCents != null && <div className="flex justify-between gap-2 text-xs text-muted"><span>Optional full payment including delivery</span><span>{money(review.fullPaymentCents)}</span></div>}
            </section>
            {requiresNote && <label className="block font-medium">
              Why keep this price? <span className="text-xs text-muted">Internal only</span>
              <textarea rows={2} maxLength={500} required value={reason} disabled={busy} onChange={e => setReason(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line bg-background px-3 py-2 text-sm" placeholder="Explain the exception for the order history" />
            </label>}
            <button type="button" onClick={send} disabled={busy || (requiresNote && !reason.trim())}
              className="w-full rounded-lg bg-brand px-3 py-3 font-semibold text-on-brand hover:bg-brand-dark disabled:opacity-50">
              {busy ? "Sending…" : resend ? "Re-send invoice" : "Email invoice"}
            </button>
          </>}
          <a href={"/admin/team-order/" + teamOrderId + "#profit"} onClick={() => dialog.current?.close()}
            className="block text-center text-xs text-muted underline underline-offset-2">Review order and costs</a>
        </div>}
      </dialog>
    </>
  );
}

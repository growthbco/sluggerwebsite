"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { InvoiceReview } from "@/lib/team-order-invoicing";
import { AdminProfitReview } from "@/components/admin-profit-review";

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function AdminInvoiceButton({
  teamOrderId, teamName, stage, resend, prepareForText, warnPrintFile, localPickup, rushShipping,
}: {
  teamOrderId: string;
  teamName: string;
  dueCents: number;
  stage: "deposit" | "balance";
  resend?: boolean;
  prepareForText?: boolean;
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
  const [sentTo, setSentTo] = useState("");
  const note = useRef<HTMLTextAreaElement>(null);
  const [readyUrl, setReadyUrl] = useState("");
  const [copied, setCopied] = useState(false);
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

  const [linkOnly, setLinkOnly] = useState(false);
  function open(forText = false) {
    setLinkOnly(forText);
    dialog.current?.showModal();
    setSentTo("");
    setDeliveryIssue(false);
    setReadyUrl("");
    setCopied(false);
    void fetchReview(localPickup ? "pickup" : "auto");
  }

  async function send(prepareOnly = false) {
    if (!review || busy || sentTo) return;
    if (requiresNote && !reason.trim()) {
      note.current?.focus();
      note.current?.reportValidity();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/team-order/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, stage, ship, prepareOnly, revision: review.revision, reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send invoice");
      if (stage === "balance") setReadyUrl(data.invoiceUrl || "");
      if (prepareOnly) { router.refresh(); return; }
      if (data.emailed) setSentTo(review.recipient);
      else setDeliveryIssue(true);
      router.refresh();
    } catch (e) {
      setReview(null);
      setError(e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError) ? e.message : "Delivery could not be confirmed. Check order history before retrying.");
    } finally {
      setBusy(false);
    }
  }

  const gmail = review && readyUrl ? "https://mail.google.com/mail/?"+new URLSearchParams({
    view:"cm", fs:"1", to:review.recipient, su:"Final invoice for "+teamName,
    body:"Hi,\n\nHere’s your final invoice for " + teamName + ". The remaining total is " +
      money(review.dueCents + review.taxCents + review.shippingCents - review.creditCents) +
      ". You can pay securely through Stripe here:\n" + readyUrl + "\n\nThank you!\nSlugger Athletics",
  }).toString() : "";
  return (
    <>
      <button type="button" onClick={()=>open()} className="text-xs display text-foreground border border-brand/50 px-2.5 py-1 hover:bg-brand/10 whitespace-nowrap">
        {resend ? "Re-send" : "Send"} {label}
      </button>
      {prepareForText && <button type="button" onClick={()=>open(true)}
        className="rounded-md border border-brand/50 px-2.5 py-1 text-xs hover:bg-brand/10">Prepare link for text</button>}
      <dialog ref={dialog} aria-label={"Review invoice for " + teamName}
        onCancel={e => { if (busy) e.preventDefault(); }}
        onClose={() => { ++request.current; setReview(null); setReason(""); }}
        className="m-auto w-[min(36rem,95vw)] max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-ink p-0 text-left text-sm text-foreground whitespace-normal [overflow-wrap:anywhere] shadow-xl backdrop:bg-black/60">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-ink pl-4 pr-1 py-1">
          <div className="min-w-0">
            <h2 className="text-base font-semibold break-words">{teamName}</h2>
            <p className="text-xs text-muted break-all">{review?.recipient ?? "Invoice review"}</p>
          </div>
          <button type="button" aria-label="Close invoice" onClick={() => dialog.current?.close()} disabled={busy}
            className="size-11 shrink-0 rounded-lg text-lg hover:bg-steel">✕</button>
        </header>
        {sentTo ? <section className="space-y-3 p-5">
          <p role="status" className="font-semibold text-emerald-500 break-words">Invoice emailed to {sentTo}</p>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-lg bg-brand px-4 py-2 text-on-brand">Done</button>
        </section> : deliveryIssue || readyUrl ? <section className="space-y-3 p-5">
          {deliveryIssue ? <p role="alert">Email delivery is unconfirmed. Check order history before retrying.</p> :
            <p role="status">Stripe link ready. No message sent. Close to text the invoice from Team Orders if SMS is available.</p>}
          {readyUrl && <>
            <input aria-label="Stripe payment link" className="w-full bg-background p-2" readOnly value={readyUrl} onFocus={e=>e.target.select()} />
            <div className="flex flex-wrap gap-x-4 text-brand [&>*]:inline-flex [&>*]:min-h-11 [&>*]:items-center">
              <button type="button" onClick={async()=>{try {await navigator.clipboard.writeText(readyUrl);setCopied(true);} catch {setError("Select the link above to copy it manually.");}}}>{copied ? "Copied" : "Copy Stripe link"}</button>
              <a href={gmail} target="_blank" rel="noreferrer">Open Gmail draft</a>
            </div>
            {error && <p role="alert">{error}</p>}
          </>}
        </section> :
        <div className="space-y-4 p-4">
          {warnPrintFile && <p className="text-xs text-muted">Print file verification is pending. The deposit comes first.</p>}
          {stage === "balance" && !linkOnly && !resend && !rush && <fieldset className="flex flex-wrap gap-2" disabled={busy}>
            <legend className="mb-2 font-semibold">Delivery</legend>
            {(["auto", "pickup"] as const).map(choice =>
              <button key={choice} type="button" aria-pressed={choice === ship} onClick={() => { if (choice !== ship) void fetchReview(choice); }}
                className="min-h-11 rounded-md border border-line px-3 py-2 text-xs aria-pressed:border-brand aria-pressed:bg-brand/10">
                {choice === "pickup" ? "Free local pickup" : "Ship to customer"}
              </button>)}
          </fieldset>}
          {error ? <div role="alert" className="space-y-3">
            <p>{error}</p>
            <button type="button" onClick={() => void fetchReview(ship)} className="min-h-11 text-brand underline">Refresh review</button>
          </div> : !review ? <p role="status">Checking pricing, delivery and tax…</p> :
          <>
            <section className="rounded-lg border border-line bg-background p-3">
              <h3 className="font-semibold">{review.localPickup ? "Pickup" : "Ship to"}</h3>
              <p className="whitespace-pre-line break-words">{review.destination.address}</p>
              {!review.localPickup && !review.destination.complete && <p className="text-xs text-amber-400">Incomplete shipping address. Check the destination before sending.</p>}
            </section>
            <section className="space-y-1 rounded-lg border border-line p-3 tabular-nums">
              {review.brandingFeeCents != null && <p className="mb-2 text-sm text-brand">
                The order subtotal includes {money(review.brandingFeeCents)} for Slugger branding removal.
              </p>}
              <div className="flex justify-between"><span>{review.stage === "deposit" ? "50% deposit" : review.stage === "full" ? "Rush payment in full" : "Balance"}</span><span>{money(review.dueCents)}</span></div>
              {review.creditCents > 0 && <div className="flex justify-between"><span>Referral credit</span><span>−{money(review.creditCents)}</span></div>}
              <div className="flex justify-between"><span>{review.taxExempt ? "Tax exempt" : review.destination.location === "outside" ? "FL sales tax · out of state" : review.destination.location === "unknown" ? "FL tax · state unknown" : "FL sales tax (7%)"}</span><span>{money(review.taxCents)}</span></div>
              <div className="flex justify-between"><span>Delivery</span><span>{review.rush ? "Included with Rush" : review.localPickup ? "Free pickup" : review.stage === "deposit" ? "On final payment" : money(review.shippingCents)}</span></div>
              <div className="flex justify-between border-t border-line pt-2 font-semibold"><span>Due now</span>
                <span>{money(review.dueCents + review.taxCents + review.shippingCents - review.creditCents)}</span></div>
              {review.fullPaymentCents != null && <div className="flex justify-between gap-2 text-xs text-muted"><span>Optional full payment including delivery</span><span>{money(review.fullPaymentCents)}</span></div>}
            </section>
            {review.existingBalance && <p className="text-xs">Resending uses the existing Stripe link. Only the email will be sent.</p>}
            <AdminProfitReview review={review.profit} />
            {requiresNote && <label className="block font-medium">
              Pricing note required to send <span className="text-xs text-muted">Staff only</span>
              <textarea ref={note} rows={2} maxLength={500} required value={reason} disabled={busy} onChange={e => setReason(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line bg-background px-3 py-2 text-sm" placeholder="Explain the exception for the order history" />
            </label>}
            {!linkOnly && <button type="button" onClick={() => void send()} disabled={busy}
              className="w-full rounded-lg bg-brand px-3 py-3 font-semibold text-on-brand hover:bg-brand-dark disabled:opacity-50">
              {busy ? "Processing invoice…" : requiresNote && !reason.trim() ? "Add a pricing note to continue" : resend ? "Re-send invoice" : "Email invoice"}
            </button>}
            {stage === "balance" && <button type="button" disabled={busy} onClick={()=>void send(true)}
              className="w-full min-h-11 rounded-lg border border-brand px-3 py-2 font-semibold">{busy && linkOnly ? "Preparing link…" : review.existingBalance ? "Get existing Stripe link · no email or text" : "Prepare Stripe link only · no email or text"}</button>}
          </>}
          {!busy && <a href={"/admin/team-order/" + teamOrderId + "#profit"} onClick={() => dialog.current?.close()}
            className="flex min-h-11 items-center justify-center text-center text-sm text-muted underline underline-offset-2">Review order and costs</a>}
        </div>}
      </dialog>
    </>
  );
}

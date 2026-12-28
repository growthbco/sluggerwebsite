"use client";

import type { OrderReply } from "@/lib/team-order-replies";
import { useState } from "react";

type Props = {
  teamOrderId: string;
  teamName: string;
  reference: string;
  contactName: string;
  phoneLast4: string | null;
  reply?: OrderReply;
  arrivalOnly?: boolean;
  finalPaymentUrl?: string | null;
  disabledReason?: string;
};

function starterMessage(contactName: string, teamName: string, reference: string) {
  const firstName = contactName.trim().split(/\s+/)[0] || "there";
  return `Hi ${firstName}, this is Slugger Athletics regarding ${teamName} (${reference}). `;
}

function arrivedPaymentMessage(contactName: string, teamName: string, finalPaymentUrl: string) {
  const firstName = contactName.trim().split(/\s+/)[0] || "there";
  return `Hey ${firstName}, it’s Slugger Athletics! Your ${teamName} order just arrived. Please pay the remaining balance today so we can ship it tomorrow. Here’s your final invoice: ${finalPaymentUrl}`;
}

export function AdminQuickText({
  teamOrderId,
  teamName,
  reference,
  contactName,
  phoneLast4,
  reply,
  arrivalOnly,
  finalPaymentUrl,
  disabledReason,
}: Props) {
  const initialMessage = starterMessage(contactName, teamName, reference);
  const [confirmed, setConfirmed] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(initialMessage);
  const [busy, setBusy] = useState(false);
  const [composerKind, setComposerKind] = useState<"general" | "arrived-payment">("general");
  const [sentKind, setSentKind] = useState<"general" | "arrived-payment" | null>(null);
  const [error, setError] = useState("");

  function showComposer(kind: "general" | "arrived-payment") {
    if (disabledReason) return;
    setConfirmed(false);
    setComposerKind(kind);
    setMessage(
      kind === "arrived-payment" && finalPaymentUrl
        ? reply ? initialMessage + "Here’s your final payment link: " + finalPaymentUrl
          : arrivedPaymentMessage(contactName, teamName, finalPaymentUrl)
        : initialMessage,
    );
    setError("");
    setOpen(true);
  }

  async function send() {
    const text = message.trim();
    if (!text || busy || (reply && !confirmed)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/team-order/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, message: text, ...(reply ? {replyToId:reply.id, requestedReply:confirmed} : {}), ...(composerKind === "arrived-payment" ? { arrivalInvoice: finalPaymentUrl } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not send the text.");
      setSentKind(composerKind);
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the text.");
    } finally {
      setBusy(false);
    }
  }

  if (arrivalOnly && (!finalPaymentUrl || disabledReason)) return (
    <span className="inline-flex max-w-full flex-col items-start gap-1 whitespace-normal">
      <button type="button" disabled className="rounded-md border border-line px-2.5 py-1 text-xs opacity-60">Text arrival + invoice</button>
      <span className="text-xs text-muted">{disabledReason || "Open Send final invoice and choose Prepare Stripe link only first."}</span>
    </span>
  );
  if (disabledReason) {
    return (
      <button type="button" disabled title={disabledReason} className="cursor-not-allowed opacity-45">
        Quick text unavailable
      </button>
    );
  }

  return (
    <>
      {finalPaymentUrl ? (
        <>
          <button
            type="button"
            className="rounded-md border border-brand/50 px-2.5 py-1 text-xs text-foreground hover:bg-brand/10"
            onClick={() => showComposer("arrived-payment")}
            title={reply ? "Review the customer conversation and reply with the existing link" : `Tell ${contactName} the order arrived and include the final-payment link`}
          >
            {sentKind === "arrived-payment" ? "Invoice text sent ✓" : reply ? "Reply with invoice" : "Text arrival + invoice"}
          </button>
          {!arrivalOnly && <button type="button" onClick={() => showComposer("general")} title={`Write a general text to ${contactName}`}>
            {sentKind === "general" ? "General text sent ✓" : "Write general text"}
          </button>}
        </>
      ) : (
        <button type="button" onClick={() => showComposer("general")} title={`Text ${contactName}`}>
          {sentKind === "general" ? "Quick text sent ✓" : reply ? "Reply to customer" : "Quick text customer"}
        </button>
      )}

      {open ? (
        <div
          className="fixed inset-0 z-[110] grid h-dvh grid-cols-1 grid-rows-1 place-items-center bg-black/65 p-2 sm:p-4"
          onClick={() => !busy && setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`quick-text-title-${teamOrderId}`}
            className="w-full min-w-0 max-w-lg whitespace-normal [overflow-wrap:anywhere] max-h-full overflow-y-auto overscroll-contain rounded-xl border border-line bg-ink shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="border-b border-line px-4 py-3">
              <h2 id={`quick-text-title-${teamOrderId}`} className="display text-lg text-foreground">
                {reply ? "Reply to " + contactName : composerKind === "arrived-payment" ? "Order arrived + final payment" : "Quick text customer"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {contactName} · {teamName} · {reference}{phoneLast4 ? ` · ending ${phoneLast4}` : ""}
              </p>
            </div>

            <form
              className="space-y-3 p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              {reply && <section className="rounded border border-line p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-muted">
                  <span>Latest incoming SMS · {new Date(reply.date).toLocaleDateString("en-US")}</span>
                  <a href={`/admin/texts?to=${encodeURIComponent(reply.phone)}`} target="_blank" rel="noreferrer" className="text-brand underline">Full conversation ↗</a>
                </div>
                <p className="mt-2 break-words">{reply.body || "Media message"}</p>
              </section>}
              <label className="block">
                <span className="display text-xs text-muted">MESSAGE</span>
                {composerKind === "arrived-payment" && <p className="my-2 text-xs text-muted">{!reply && "Confirm you can ship tomorrow. "}Keep the final invoice link in the message.</p>}
                <textarea
                  autoFocus={window.matchMedia("(pointer: fine)").matches}
                  value={message}
                  onChange={(event) => setMessage(event.target.value.slice(0, 1500))}
                  rows={6}
                  maxLength={1500}
                  className="mt-2 w-full max-h-[40dvh] resize-y border border-line bg-steel px-3 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none"
                  placeholder="Type your message"
                />
              </label>
              <div className="flex items-start justify-between gap-4 text-xs text-muted">
                <p>Sends from the Slugger business number and saves in Texts.</p>
                <span className="shrink-0">{message.length}/1500</span>
              </div>
              {reply && <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 size-5 shrink-0" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />
                This replies to the customer’s request. It won’t sign them up for automated texts.
              </label>}
              {error ? <p role="alert" className="text-sm text-red-400">{error}</p> : null}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={busy}
                  className="min-h-11 border border-line px-4 text-sm text-muted hover:text-foreground disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !message.trim() || (!!reply && !confirmed)}
                  className="min-h-11 bg-brand px-5 display text-sm text-on-brand hover:bg-brand-dark disabled:opacity-50"
                >
                  {busy ? "Sending…" : "Send text"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

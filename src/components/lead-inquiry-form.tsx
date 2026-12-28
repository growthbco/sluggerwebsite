"use client";

import { useRef, useState } from "react";
import { trackLead } from "@/lib/marketing-analytics";
import { inquiryMessage, LEAD_INQUIRIES, type InquiryKind } from "@/lib/lead-inquiries";

export function LeadInquiryForm({ kind }: { kind: InquiryKind }) {
  const config = LEAD_INQUIRIES[kind];
  const sending = useRef(false);
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const input = "mt-2 min-h-12 w-full min-w-0 border border-line bg-ink px-3 py-3 text-base text-foreground focus:border-brand focus:outline-2 focus:outline-brand";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const fields = Object.fromEntries(config.fields.map(field => [field.name, value(field.name)]));
    sending.current = true;
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/contact", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: value("name"), email: value("email"), subject: config.subject, message: inquiryMessage(kind, fields, value("notes")) }),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true || (result.emailed !== true && result.notified !== true)) throw new Error("We couldn’t confirm delivery of your request. Please try again or email apparel@sluggerathletics.com.");
      trackLead("contact_quote");
      setStatus("done");
    } catch (cause) {
      sending.current = false;
      setError(cause instanceof Error ? cause.message : "Could not send your request. Please try again.");
      setStatus("error");
    }
  }

  if (status === "done") return <div role="status" className="border border-brand bg-brand/10 p-6"><h3 className="display text-2xl text-foreground">Request received</h3><p className="mt-3 text-muted">We&apos;ll review your details and reply by email. This is an inquiry, not a paid order or a confirmed shipping date.</p></div>;

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="min-w-0"><label htmlFor={`${kind}-name`} className="display text-sm">Your name *</label><input id={`${kind}-name`} name="name" autoComplete="name" required maxLength={120} className={input} /></div>
        <div className="min-w-0"><label htmlFor={`${kind}-email`} className="display text-sm">Email *</label><input id={`${kind}-email`} name="email" type="email" autoComplete="email" required maxLength={254} className={input} /></div>
        {config.fields.map(field => <div key={field.name} className="min-w-0">
          <label htmlFor={`${kind}-${field.name}`} className="display text-sm">{field.label}{field.required ? " *" : " (optional)"}</label>
          {field.options ? <select id={`${kind}-${field.name}`} name={field.name} required={field.required} className={input} defaultValue=""><option value="" disabled>Select an option</option>{field.options.map(option => <option key={option}>{option}</option>)}</select> : <input id={`${kind}-${field.name}`} name={field.name} type={field.type || "text"} min={field.type === "number" ? field.required ? 1 : 0 : undefined} step={field.type === "number" ? 1 : undefined} maxLength={200} required={field.required} className={input} aria-describedby={field.hint ? `${kind}-${field.name}-hint` : undefined} />}
          {field.hint && <p id={`${kind}-${field.name}-hint`} className="mt-2 text-sm text-muted">{field.hint}</p>}
        </div>)}
      </div>
      <div><label htmlFor={`${kind}-notes`} className="display text-sm">{kind === "league" ? "Designs, sponsor logos, other items, or questions" : "Colors, fabric questions, and anything you want to inspect"} (optional)</label><textarea id={`${kind}-notes`} name="notes" maxLength={4000} rows={4} className={input} /></div>
      <p className="text-sm text-muted">No payment is collected here. We&apos;ll confirm availability, pricing, and timing with you. <a href="/privacy" className="text-brand underline">Privacy policy</a>.</p>
      {error && <p role="alert" className="text-sm text-brand">{error}</p>}
      <button disabled={status === "sending"} className="display min-h-12 w-full bg-brand px-4 py-3 text-center text-on-brand hover:bg-brand-dark disabled:opacity-60">{status === "sending" ? "Sending…" : config.button}</button>
    </form>
  );
}

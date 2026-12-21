"use client";

import { useEffect, useRef, useState } from "react";
import { DESIGN_REPLY_LIMIT, TEXT_LIMIT } from "@/lib/customer-text-review";

type ReviewProps = {
  original: string;
  channel: "SMS" | "WhatsApp" | "Design reply";
  recipient: string;
  attachments: number;
  scheduledFor?: string;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSend: (finalText: string) => void;
};

// The caller mounts a fresh review for each draft. Nothing in this component
// can send a message except the explicit confirmation button.
export function CustomerTextReview({
  original, channel, recipient, attachments, scheduledFor, busy, error, onCancel, onSend,
}: ReviewProps) {
  const modal = useRef<HTMLDialogElement>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [edited, setEdited] = useState("");
  const [status, setStatus] = useState<"waiting" | "ready" | "failed" | "manual">("waiting");
  const [attempt, retry] = useState(0);
  const waiting = status === "waiting";
  const ready = status === "ready" || status === "manual";
  const design = channel === "Design reply";
  const limit = design ? DESIGN_REPLY_LIMIT : TEXT_LIMIT;
  const tooLong = edited.length > limit;

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let abandoned = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(design ? "/api/admin/design-request/polish" : "/api/admin/sms/polish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: original }),
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const { suggestion: copy } = await response.json();
        if (typeof copy !== "string" || !copy.trim() || copy.length > limit) throw Error();
        if (abandoned) return;
        setSuggestion(copy);
        setEdited(copy);
        setStatus("ready");
      } catch {
        if (!abandoned) setStatus("failed");
      } finally {
        clearTimeout(timeout);
      }
    }, 0);
    return () => {
      abandoned = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [original, attempt, design, limit]);

  const secondary = "min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-steel-2 disabled:opacity-50";
  return (
    <dialog ref={modal} aria-labelledby="text-review-title" onCancel={e => {
      e.preventDefault();
      if (!busy) onCancel();
    }} className="m-auto max-h-[92dvh] w-[min(34rem,94vw)] overflow-auto rounded-2xl border border-line bg-steel text-foreground shadow-2xl backdrop:bg-black/55">
      <div className="grid gap-4 p-4 sm:p-6">
        <header>
          <h2 className="text-xl font-semibold tracking-tight" id="text-review-title">Review your message</h2>
          <p className="mt-1 break-words text-sm text-muted">
            {channel} to {recipient}{attachments > 0 && " · " + attachments + (attachments === 1 ? " attachment" : " attachments")}
          </p>
          {scheduledFor && <p className="mt-1 text-sm font-medium">Scheduled for {scheduledFor}</p>}
        </header>
        <div className="rounded-xl bg-background p-3">
          <h3 className="mb-1 text-xs font-semibold text-muted">Your draft</h3>
          <p className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere text-sm">{original}</p>
        </div>
        {waiting && <p role="status" className="text-sm text-muted">Checking tone and grammar…</p>}
        {status === "failed" && <div>
          <p role="alert" className="mb-3 text-sm">We couldn’t verify a rewrite. Nothing was sent. You can try again or review the wording yourself.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} onClick={() => {setStatus("waiting"); retry(n => n + 1);}}>Try again</button>
            <button type="button" className={secondary} onClick={() => {setEdited(original); setStatus("manual");}}>Review manually</button>
          </div>
        </div>}
        {ready && <div>
          <label htmlFor="review-text" className="block text-sm font-semibold">Message to send</label>
          <p className="mt-1 text-xs text-muted" id="review-reminder">
            {suggestion === original ? "No changes suggested. " : suggestion ? "AI suggestion. " : ""}
            {design ? "Check names, colors, placement and dates before sending." : "Check names, prices, sizes and dates before sending."}
          </p>
          <textarea id="review-text" value={edited} rows={5} disabled={busy} aria-describedby="review-reminder"
            className="mt-2 w-full resize-y rounded-xl border border-line bg-background px-3 py-2 text-base leading-relaxed"
            onChange={e => setEdited(e.target.value)}/>
          <div className="flex min-h-8 items-center justify-between gap-2">
            {suggestion && suggestion !== original && <button type="button" disabled={busy} className="py-1 text-sm text-brand hover:underline"
              onClick={() => setEdited(edited === original ? suggestion : original)}>
              {edited === original ? "Restore suggestion" : "Use original"}
            </button>}
            <span className={"ml-auto text-xs " + (tooLong ? "text-red-500" : "text-muted")}>{edited.length} / {limit}</span>
          </div>
        </div>}
        {error && <p className="text-sm text-red-500" role="alert">{error}</p>}
        <footer className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancel</button>
          {ready && <button type="button" className="min-h-11 rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-dark disabled:opacity-50"
            disabled={busy || !edited.trim() || tooLong} onClick={() => onSend(edited.trim())}>
            {scheduledFor ? busy ? "Scheduling…" : "Schedule SMS" : busy ? "Sending…" : design ? "Send reply" : "Send " + channel}
          </button>}
        </footer>
      </div>
    </dialog>
  );
}

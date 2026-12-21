"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { editableStages, stageNames, type EditableStage } from "@/lib/team-order-stage";

type Props = { id: string; team: string; reference: string; status: EditableStage };

export function AdminTeamOrderStatus({ id, team, reference, status }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(status);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;

  function show() {
    setError("");
    setChoice(status);
    setOpen(true);
  }

  async function save() {
    if (busy || choice === status) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/team-order/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId: id, from: status, to: choice }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.status !== choice) {
        setError(data?.error || "Couldn’t verify the change. Refresh the order and check its status.");
        return;
      }
      dialog.current?.close();
      startRefresh(() => router.refresh());
    } catch {
      setError("Connection interrupted. Refresh the order and check its status before retrying.");
    } finally {
      setSaving(false);
    }
  }

  return <>
    <button type="button" aria-haspopup="dialog" onClick={show} disabled={busy}
      className="min-h-9 whitespace-nowrap rounded-lg border border-brand/50 bg-brand/5 px-3 py-2 text-sm font-semibold text-foreground hover:bg-brand/15 disabled:opacity-60">
      {refreshing ? "Updating…" : "Change status"}
    </button>
    {open && <dialog ref={node => {
      dialog.current = node;
      if (node && !node.open) node.showModal();
    }} aria-labelledby={title} onClose={() => setOpen(false)} onCancel={event => { if (busy) event.preventDefault(); }}
      className="m-auto max-h-[92dvh] w-[min(28rem,94vw)] overflow-auto rounded-2xl border border-line bg-steel text-left text-base font-normal normal-case tracking-normal whitespace-normal text-foreground shadow-2xl backdrop:bg-black/55">
      <div className="space-y-5 p-5 sm:p-6">
        <header>
          <h2 id={title} className="text-xl font-semibold tracking-tight">Change order status</h2>
          <p className="mt-1 break-words text-sm text-muted">{team} · {reference}</p>
        </header>
        <fieldset className="grid gap-2" disabled={busy}>
          <legend className="sr-only">Order status</legend>
          {editableStages.map(value => (
            <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${choice === value ? "border-brand bg-brand/10" : "border-line hover:bg-background/60"}`}>
              <input className="mt-1 size-4 shrink-0 accent-brand" type="radio" name={title} value={value}
                checked={choice === value} onChange={() => setChoice(value)} />
              <span className="flex-1">
                <span className="flex items-center justify-between gap-2 font-semibold">
                  {stageNames[value]}
                  {value === status && <span className="text-xs font-medium text-muted">Current</span>}
                </span>
                <span className="block text-sm text-muted">{value === "paid" ? "Awaiting shipping or pickup." : "The team is making this order."}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-sm leading-relaxed text-muted">
          Payment stays <strong className="text-foreground">paid in full</strong>. Customers can see the updated status when they check their order. No message will be sent.
        </p>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <footer className="flex items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}
            className="min-h-11 rounded-lg border border-line px-4 text-sm font-medium hover:bg-background">Cancel</button>
          <button type="button" disabled={busy || choice === status} onClick={save}
            className="min-h-11 rounded-lg bg-brand px-4 text-sm font-semibold text-on-brand hover:bg-brand-dark disabled:opacity-50">
            {saving ? "Saving…" : "Save status"}
          </button>
        </footer>
      </div>
    </dialog>}
  </>;
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const STATUSES = [
  ["new", "New"],
  ["reviewing", "Reviewing"],
  ["needs_information", "Needs information"],
  ["resolved", "Resolved"],
  ["not_covered", "Not covered"],
] as const;

export function AdminOrderIssueReview({
  id,
  initialStatus,
  initialNotes,
  discordNotified,
}: {
  id: string;
  initialStatus: string;
  initialNotes: string | null;
  discordNotified: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [busy, setBusy] = useState<"save" | "notify" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [notified, setNotified] = useState(discordNotified);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("save");
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/admin/order-issues/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, internalNotes: notes }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Could not save the review. Please try again.");
      setMessage("Internal review saved. No customer message was sent.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the review.");
    } finally {
      setBusy(null);
    }
  }

  async function notify() {
    setBusy("notify");
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/admin/order-issues/${encodeURIComponent(id)}/notify`, { method: "POST" });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.notified === false) throw new Error(result?.error || "Discord notification is still pending. The report is saved.");
      setNotified(true);
      setMessage("Report notification sent to Discord.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the Discord notification.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-xl border border-line bg-steel p-5 sm:p-6">
      <h2 className="display text-xl text-foreground">Staff review</h2>
      <p className="mt-2 text-sm text-muted">Review the evidence and order record before choosing an outcome. Status and notes are internal; saving does not email or text the customer.</p>
      <form onSubmit={save} className="mt-5 space-y-4">
        <div>
          <label htmlFor="issue-review-status" className="block text-sm text-foreground">Status</label>
          <select id="issue-review-status" value={status} onChange={(event) => setStatus(event.target.value)} disabled={busy !== null} className="mt-2 min-h-11 w-full rounded border border-line bg-background px-3 text-sm text-foreground">
            {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="issue-review-notes" className="block text-sm text-foreground">Internal review notes</label>
          <textarea id="issue-review-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={6} maxLength={10000} disabled={busy !== null} placeholder="Findings, evidence still needed, and the proposed resolution…" className="mt-2 w-full rounded border border-line bg-background px-3 py-2 text-sm text-foreground" />
          <p className="mt-1 text-xs text-muted">Record the reason for the decision and any next steps. This field is never sent to the customer.</p>
        </div>
        <button type="submit" disabled={busy !== null} className="inline-flex min-h-11 items-center rounded bg-brand px-5 display text-sm text-on-brand hover:bg-brand-dark disabled:opacity-50">{busy === "save" ? "Saving…" : "Save internal review"}</button>
      </form>
      {!notified && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="text-sm text-amber-300">This report is saved, but its Discord notification is pending.</p>
          <button type="button" onClick={notify} disabled={busy !== null} className="mt-3 inline-flex min-h-11 items-center rounded border border-brand/50 px-4 display text-sm text-brand hover:bg-brand/10 disabled:opacity-50">{busy === "notify" ? "Sending…" : "Retry Discord notification"}</button>
        </div>
      )}
      {message && <p role="status" className="mt-4 text-sm text-emerald-300">{message}</p>}
      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
    </section>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ProofInboxReview({ id, email, proofAt, held, due }: {
  id: string; email: string; proofAt: string; held: boolean | null; due: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function review(action: "record_reply" | "reviewed_archive") {
    if (!window.confirm(action === "record_reply"
      ? "Record a customer reply and stop automatic reminders for this proof? No message will be sent."
      : "I checked email and texts and found no reply. Archive this request and its Discord thread?")) return;
    setBusy(true);
    setStatus("");
    try {
      const res = await fetch("/api/admin/design-request/review", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, proofAt, action }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error(result.error || "Could not save the review.");
      setStatus(action === "record_reply" ? "Reply recorded. Reminders paused." : "Request archived.");
      router.refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save the review.");
      setBusy(false);
    }
  }
  const search = "https://mail.google.com/mail/u/?authuser=apparel%40sluggerathletics.com#search/" +
    encodeURIComponent("from:" + email.trim());
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <a className="py-2 text-brand underline" href={search} target="_blank" rel="noreferrer">Check Gmail ↗</a>
      {!held && <button type="button" className="border border-line px-3 py-2" disabled={busy}
        onClick={() => review("record_reply")}>Record outside reply</button>}
      {due && held === false && <button type="button" className="border border-line px-3 py-2 text-muted"
        disabled={busy} onClick={() => review("reviewed_archive")}>No reply · Archive</button>}
      {status && <span role="status">{status}</span>}
    </div>
  );
}

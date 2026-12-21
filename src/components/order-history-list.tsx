"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AdminDiscordFeed } from "./admin-discord-feed";
import type { HistoryEvent } from "@/lib/order-history";

const filters = ["All", "Status", "Email", "Texts", "Discord", "Artwork", "Payment", "Issues"] as const;
const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});

export function OrderHistoryList({ events, notes, teamOrderId, separateDesignId }: {
  events: HistoryEvent[]; notes: string[]; teamOrderId?: string; separateDesignId?: string;
}) {
  const [designView, setDesignView] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [limit, setLimit] = useState(4);
  const issues = events.filter(event => event.issue);
  const visible = filter === "All" ? events : filter === "Issues" ? issues : events.filter(e => e.channel === filter);
  return (
    <>
      <p className="mt-1 text-sm text-muted">
        {filter === "Discord" && teamOrderId
          ? "Staff only · Posts come from the linked Discord thread. A thread can cover multiple orders."
          : "Eastern time · A saved message doesn’t confirm delivery. Text previews match an order or proof reference or link."}
      </p>
      <div role="group" aria-label="Filter order history" className="flex flex-wrap gap-1 mt-3">
        {filters.map(label => (
          <button key={label} type="button" aria-pressed={filter === label}
            onClick={() => { setFilter(label); setLimit(4); }}
            className={`rounded-md px-3 py-2 text-sm font-medium hover:bg-brand/15 ${filter === label
              ? "bg-brand/20 text-foreground" : label === "Issues" && issues.length ? "text-red-400" : "text-muted"}`}>
            {label}{label === "Issues" ? ` (${issues.length})` : ""}
          </button>
        ))}
      </div>
      {filter === "Discord" && teamOrderId && <>
        <div className="my-4 border-t border-line pt-4">
          {separateDesignId && <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Choose Discord thread">
            {["Order thread", "Design thread"].map((title, i) => (
              <button key={title} type="button" aria-pressed={designView === Boolean(i)} onClick={() => setDesignView(Boolean(i))}
                className={"border py-1.5 px-3 text-sm " + (designView === Boolean(i) ? "border-brand bg-brand/15" : "border-line text-muted")}>{title}</button>
            ))}
          </div>}
          {designView && separateDesignId ? <AdminDiscordFeed designRequestId={separateDesignId} /> : <AdminDiscordFeed teamOrderId={teamOrderId} />}
        </div>
        <h3 className="display border-t border-line pt-4">Discord sync history</h3>
      </>}
      {notes.map(note => <p key={note} className="mt-2 text-sm text-muted">{note}</p>)}
      <div aria-live="polite" className="mt-3">
        {!visible.length && <p className="text-sm text-muted">
          {filter === "Issues" ? "No issues in the available records." : "No matching events recorded."}
        </p>}
        <ol className="divide-y divide-line">
          {visible.slice(0, limit).map((event, index) => (
            <li key={`${event.at}-${index}`} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 py-3 text-sm sm:grid-cols-[5rem_1fr_auto]">
              <span className={event.issue ? "text-red-400 font-medium" : "text-muted"}>{event.channel}</span>
              <time dateTime={event.at} className="text-right text-xs text-muted sm:col-start-3 sm:row-start-1 sm:pt-0.5">
                {when.format(new Date(event.at))}
              </time>
              <div className="col-span-2 min-w-0 [overflow-wrap:anywhere] sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <p className={event.issue ? "font-semibold text-red-400" : "font-medium text-foreground"}>{event.title}</p>
                {event.detail && <p className="text-muted mt-0.5">{event.detail}</p>}
                {event.retry && <EmailRetry key={event.retry.eventId} {...event.retry} />}
                {event.discordSummary && <a className="inline-block text-brand underline py-1" href={event.discordSummary}>Review Discord sync</a>}
              </div>
            </li>
          ))}
        </ol>
      </div>
      {visible.length > 4 && <div className="flex flex-wrap gap-4 text-sm text-brand">
        {limit < visible.length && <button type="button" className="py-2 hover:underline" onClick={() => setLimit(n => n + 20)}>
          Show older events ({visible.length - limit})
        </button>}
        {limit > 4 && <button type="button" className="py-2 hover:underline" onClick={() => setLimit(4)}>Show fewer</button>}
      </div>}
    </>
  );
}

function EmailRetry({ teamOrderId, eventId, recipient }: NonNullable<HistoryEvent["retry"]>) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "confirm" | "sending" | "done">("idle");
  const [notice, setNotice] = useState("");
  async function retry() {
    if (state !== "confirm") return;
    setState("sending");
    try {
      const response = await fetch("/api/admin/team-order/retry-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamOrderId, eventId }),
      });
      const data = await response.json();
      setNotice(response.ok && data.ok ? "Email accepted by the provider." : data.error || "Check the email provider before retrying.");
    } catch {
      setNotice("Could not confirm the result. Check the email provider before retrying.");
    } finally {
      setState("done");
      router.refresh();
    }
  }
  if (state === "idle") return <button className="text-brand underline py-1" type="button" onClick={() => setState("confirm")}>Retry email only</button>;
  if (state !== "confirm") return <p role="status">{state === "sending" ? "Resending email…" : notice}</p>;
  return <div className="mt-2">
    <p>Send this email again to {recipient}? Check the provider first to avoid a duplicate.</p>
    <button type="button" className="mt-1 rounded bg-brand text-on-brand px-3 py-2 font-medium" onClick={retry}>Resend email</button>
    <button type="button" className="ml-2 px-3 py-2" onClick={() => setState("idle")}>Cancel</button>
  </div>;
}

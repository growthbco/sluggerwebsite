"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";

import { useRouter } from "next/navigation";
import { matchesSearch, needsNext, outcomes, type HistoryRow } from "@/lib/call-state";
import type { Caller } from "@/lib/call-context";

const fmtDur = (sec: number) => {
  if (!sec || sec < 0) return "0:00";
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};
const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

// Only load audio on playback. The recorded segment can be shorter than the call.
function CallPlayer({ src, totalSec }: { src: string; totalSec: number }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  // Prefer the browser's real duration once known, else the recording's reported length.
  const [realDur, setRealDur] = useState<number | null>(null);
  const total = realDur && realDur > 0 && Number.isFinite(realDur) ? realDur : totalSec;
  const pct = total > 0 ? Math.min(100, (cur / total) * 100) : 0;

  function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (!loaded) { a.src = src; setLoaded(true); }
    if (a.paused) {
      setFailed(false);
      void a.play().catch(() => { setPlaying(false); setFailed(true); setLoaded(false); });
    } else { a.pause(); setPlaying(false); }
  }
  function seek(e: React.MouseEvent<HTMLDivElement>) {
    const a = audioRef.current;
    if (!a || total <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (!loaded) { a.src = src; setLoaded(true); }
    a.currentTime = frac * total;
    setCur(frac * total);
  }

  return (
    <div className="mt-3 flex items-center gap-3 rounded-lg border border-line bg-background/60 px-3 py-2">
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => { setPlaying(false); setFailed(true); setLoaded(false); }}
        onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setRealDur(d); }}
        onEnded={() => { setPlaying(false); setCur(0); }}
        className="hidden"
      />
      <span className="sr-only">Recording duration</span>
      {failed && <span role="alert" className="text-xs">Audio unavailable. Retry play.</span>}
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : "Play"}
        className="grid place-items-center h-11 w-11 shrink-0 rounded-full bg-brand text-on-brand hover:bg-brand-dark"
      >
        {playing ? (
          <span className="flex gap-[3px]"><span className="block w-[3px] h-4 bg-current" /><span className="block w-[3px] h-4 bg-current" /></span>
        ) : (
          <span className="ml-0.5 block h-0 w-0 border-y-[7px] border-y-transparent border-l-[12px] border-l-current" />
        )}
      </button>
      <div
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const a = audioRef.current;
          if (!a || !loaded) return;
          a.currentTime = Math.max(0, Math.min(total, cur + (e.key === "ArrowRight" ? 5 : -5)));
        }}
        onClick={seek}
        className="relative flex-1 h-2 rounded-full bg-line/60 cursor-pointer"
        role="slider"
        aria-label="Seek"
        aria-valuenow={Math.round(cur)}
        aria-valuemax={Math.round(total)}
        tabIndex={0}
      >
        <span className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${pct}%` }} />
        <span className="absolute top-1/2 -translate-y-1/2 h-3 w-3 rounded-full bg-brand shadow" style={{ left: `calc(${pct}% - 6px)` }} />
      </div>
      <span className="shrink-0 tabular-nums text-xs text-muted w-[74px] text-right">
        {fmtDur(cur)} / {fmtDur(total)}
      </span>
    </div>
  );
}

const control = "min-h-10 rounded-md border border-line bg-steel px-3 py-2 text-sm text-foreground";
const action = control + " hover:border-brand disabled:opacity-50";
const primary = "rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand disabled:opacity-50";
const dateET = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
function display(phone: string) {
  return "(" + phone.slice(2, 5) + ") " + phone.slice(5, 8) + "-" + phone.slice(8);
}

function ContactPanel({ phone, caller, row }: { phone: string; caller: Caller; row: HistoryRow }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState("note");
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const [name, setName] = useState(caller.name ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function save(rename: boolean) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const body = rename ? { phone, name: name.trim() } : {
        phone, name: caller.name, note, outcome, references: ["Call " + (row.time?.slice(0, 19) ?? "unknown") + "Z"],
        nextFollowUpAt: needsNext.has(outcome) ? new Date(next).toISOString() : null,
      };
      const res = await fetch(rename ? "/api/admin/sms" : "/api/admin/follow-ups", {
        method: rename ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Unable to save.");
      if (!rename) { setNote(""); setNext(""); setOutcome("note"); }
      setNotice(rename ? "Contact saved." : "Saved to shared follow-up history.");
      router.refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Save failed. Try again.");
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-3 grid gap-5 border-t border-line pt-4 text-sm sm:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <form onSubmit={e => { e.preventDefault(); void save(true); }}>
          <label className="block text-xs text-muted">Contact name
            <input className={control + " mt-1 w-full"} value={name} required maxLength={80} onChange={e => setName(e.target.value)} />
          </label>
          <button className={action + " mt-2"} disabled={busy || !name.trim() || name.trim() === caller.name}>{caller.name ? "Update contact" : "Create contact"}</button>
        </form>
        <h3 className="font-semibold">Designs and orders</h3>
        {!caller.records.length && <p className="text-muted">No matching records by phone.</p>}
        {caller.records.map(r => <Link key={r.href} href={r.href} prefetch={false} className="block break-words text-brand underline">{r.reference} · {r.label}</Link>)}
        <h3 className="font-semibold">Recent internal notes</h3>
        {!caller.notes.length && <p className="text-muted">No notes yet.</p>}
        {caller.notes.map((n, i) => <div key={i} className="break-words whitespace-pre-line">
          <p className="text-xs text-muted">{n.staff || "Staff"} · {fmtTime(n.time)} ET</p>{n.body}
        </div>)}
      </div>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save(false); }}>
        <h3 className="font-semibold">Log this call</h3>
        <p className="text-xs text-muted">Outcomes update the shared queue for this phone number. An internal note alone leaves the queue unchanged.</p>
        <label className="block">Outcome
          <select className={control + " mt-1 w-full"} value={outcome} onChange={e => setOutcome(e.target.value)}>
            <option value="note">Internal note only</option>
            {!caller.blocked && outcomes.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="block">Internal notes
          <textarea className={control + " mt-1 w-full"} rows={4} value={note} maxLength={1200} onChange={e => setNote(e.target.value)}
            required={["note", "spoke_follow_up", "completed", "not_interested", "needs_gary"].includes(outcome)} />
        </label>
        {needsNext.has(outcome) && <label className="block">Next call (your local time)
          <input type="datetime-local" required className={control + " mt-1 w-full"} value={next} onChange={e => setNext(e.target.value)} />
        </label>}
        {outcome === "do_not_call" && <p role="alert">This blocks outbound dialing until staff reopens the contact.</p>}
        <button className={primary} disabled={busy || (caller.blocked && outcome !== "note")}>{busy ? "Saving…" : outcome === "note" ? "Save note" : "Save outcome"}</button>
        <p role="status">{notice}</p>
      </form>
    </div>
  );
}

type Props = {
  calls: HistoryRow[]; callers: Record<string, Caller> | null;
  coleUnavailable?: boolean;
  pages: number; through: string; more: boolean; audioUnavailable: boolean; partialAudio: boolean;
};
export function AdminCallsList({ calls, callers, coleUnavailable, pages, through, more, audioUnavailable, partialAudio }: Props) {
  const router = useRouter();
  const [filter, setFilter] = useState("All");
  const [direction, setDirection] = useState("Both");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [end, setEnd] = useState(through);
  const [grouped, setGrouped] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const base = useMemo(() => calls.filter(c => {
    const person = c.phone ? callers?.[c.phone] : null;
    if (direction !== "Both" && c.inbound !== (direction === "Inbound")) return false;
    const date = c.time ? dateET.format(new Date(c.time)) : "";
    if ((from && date < from) || (through && date > through)) return false;
    return matchesSearch(search, c.phone ?? c.coleFrom ?? null, [person?.name, ...person?.records.map(r => r.reference + " " + r.label) ?? []].join(" "));
  }), [calls, callers, direction, search, from, through]);

  const filters: Record<string, (c: HistoryRow) => boolean> = {
    All: () => true, Missed: c => c.status === "Missed", Answered: c => c.status === "Answered",
    ...(!coleUnavailable ? { Cole: (c: HistoryRow) => c.coleFrom !== undefined } : {}),
    Unverified: c => c.status === "Unverified", Recorded: c => Boolean(c.recordingSid),
    "Needs callback": c => Boolean(c.phone && callers?.[c.phone]?.state === "Needs callback"),
  };
  const visible = base.filter(filters[filter]);
  const groupedRows = new Map<string, HistoryRow[]>();
  for (const row of visible) {
    const key = grouped && row.phone || row.sid;
    const rows = groupedRows.get(key) ?? [];
    rows.push(row);
    groupedRows.set(key, rows);
  }
  return (
    <div className="crm-calls space-y-4">
      {(!callers || audioUnavailable || coleUnavailable) && <div role="alert" className="border border-amber-500 p-3 text-sm">
        {coleUnavailable && "Cole call details unavailable. Showing provider history. "}
        {!callers && "Contact and callback data unavailable. Contact actions disabled. "}
        {audioUnavailable && "Recording information unavailable. "}
        <button className="underline" onClick={() => router.refresh()}>Retry</button>
      </div>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="grow text-xs text-muted">Search loaded calls
          <input className={control + " mt-1 block w-full"} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, phone, team or reference" />
        </label>
        <label className="text-xs text-muted">Direction
          <select className={control + " mt-1 block"} value={direction} onChange={e => setDirection(e.target.value)}>
            <option>Both</option><option>Inbound</option><option>Outbound</option>
          </select>
        </label>
        <label className="text-xs text-muted">From (ET)
          <input type="date" className={control + " mt-1 block"} value={from} max={end} onChange={e => setFrom(e.target.value)} />
        </label>
        <form className="flex items-end gap-2" onSubmit={e => {
          e.preventDefault();
          router.push("/admin/calls?through=" + end, { scroll: false });
        }}>
          <label className="text-xs text-muted">Through (ET)
            <input type="date" className={control + " mt-1 block"} name="through" min={from} value={end} onChange={e => setEnd(e.target.value)} />
          </label>
          <button className={action}>Load</button>
        </form>
      </div>
      <div className="call-filters flex flex-wrap gap-2">
        {Object.entries(filters).map(([key, test]) => <button key={key} type="button" aria-pressed={filter === key}
          className={filter === key ? primary : action} onClick={() => setFilter(key)}>{key} · {base.filter(test).length}</button>)}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />Group by caller</label>
      </div>
      <p className="text-sm text-muted">{visible.length} matching calls · {calls.length} loaded
        {more && " · Older history available"} · <button className="underline" onClick={() => router.refresh()}>Refresh</button>
      </p>
      {!visible.length && <p>{calls.length ? "Nothing matches this view." : "No calls in this period."}</p>}
      {[...groupedRows].map(([key, rows]) => {
        const open = expanded.includes(key);
        return <section key={key} className="call-group space-y-2">
          {rows.length > 1 && <button className="text-sm text-brand underline" aria-expanded={open}
            onClick={() => setExpanded(open ? expanded.filter(k => k !== key) : [...expanded, key])}>
            {open ? "Collapse" : "Expand"} {rows.length} calls · {display(key)}
          </button>}
          {(open ? rows : rows.slice(0, 1)).map(row => {
            const phone = row.phone;
            const caller = phone ? callers?.[phone] : null;
            return <article key={row.sid} className="min-w-0 rounded-xl border border-line bg-steel p-4">
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  {row.inbound ? <>
                    <h2 className="font-semibold">{caller?.name || "Incoming call"} {row.coleFrom !== undefined &&
                      <span className="ml-1 rounded-full bg-brand/10 px-2 py-1 text-xs text-brand">Cole</span>}</h2>
                    <div className="my-1 flex flex-wrap items-center gap-3">
                      <p className="text-sm">Called from <strong className="select-all text-base tabular-nums">{phone ? display(phone) : row.coleFrom || "Private or unavailable"}</strong></p>
                      {phone && caller && !caller.blocked && row.status !== "In progress" &&
                        <button type="button" className={primary + " min-h-11 inline-flex items-center gap-2"}
                          aria-label={"Call back " + display(phone)}
                          onClick={() => window.dispatchEvent(new CustomEvent("slugger-callback", { detail: { phone } }))}>
                          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                            <path d="M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2Z" />
                          </svg>Call back
                        </button>}
                    </div>
                  </> : <h2 className="font-semibold">{caller?.name || (phone ? display(phone) : "Unavailable number")}</h2>}
                  <p className="text-xs text-muted">{!row.inbound && caller?.name && phone && display(phone) + " · "}{row.inbound ? "Inbound" : "Outbound"} · {fmtTime(row.time)} ET · Total {fmtDur(row.durationSec)}</p>
                </div>
                <div className="text-right text-sm">
                  <strong className={row.status === "Missed" ? "text-amber-600" : "text-foreground"}>{row.status}</strong>
                  {caller?.state && <p className="text-xs">Contact · {caller.state}{caller.next && " · " + fmtTime(caller.next) + " ET"}</p>}
                </div>
              </div>
              {row.recordingSid ? <CallPlayer src={"/api/admin/calls/recording/" + row.recordingSid} totalSec={row.recordingSec} /> :
                <p className="mt-2 text-xs text-muted">{!row.inbound ? "Outbound recording is off." : audioUnavailable || partialAudio ? "No audio in loaded recordings." : "No recording available."}</p>}
              {phone && caller && <>
                {caller.records[0] && <p className="mt-2 truncate text-sm">{caller.records[0].reference} · {caller.records[0].label}</p>}
                {caller.updatedBy && <p className="mt-2 text-xs text-muted">Last follow-up by {caller.updatedBy} · {fmtTime(caller.updatedAt)} ET</p>}
                {caller.notes[0] && <p className="mt-2 line-clamp-2 text-sm text-muted">{caller.notes[0].staff || "Staff"} · {caller.notes[0].body}</p>}
                {!caller.blocked && <div className="call-actions mt-3 flex flex-wrap gap-2">
                  {!row.inbound && <button className={primary} onClick={() => window.dispatchEvent(new CustomEvent("slugger-dial", { detail: { phone } }))}>Call again</button>}
                  <Link prefetch={false} className={action} href={"/admin/texts?to=" + encodeURIComponent(phone)}>{caller.thread ? "Messages" : "New message"}</Link>
                </div>}
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-brand">Contact details · Notes &amp; outcomes</summary>
                  <ContactPanel phone={phone} caller={caller} row={row} />
                </details>
              </>}
            </article>;
          })}
        </section>;
      })}
      {more && (pages < 5 ? <button className={action} onClick={() => router.push("/admin/calls?pages=" + (pages + 1) + "&through=" + through, { scroll: false })}>Load older calls</button>
        : <p>Set an earlier Through date to look further back.</p>)}
    </div>
  );
}

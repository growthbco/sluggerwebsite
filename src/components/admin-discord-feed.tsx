"use client";

import { useEffect, useRef, useState } from "react";
import type { DiscordFeed, DiscordFeedMessage } from "@/lib/discord-feed";
import { discordTracking } from "@/lib/discord-tracking";
import { inboundTrackingUrlFor } from "@/lib/tracking";

type Source = { teamOrderId: string } | { designRequestId: string };
const date = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit",
});
const action = "text-xs font-medium text-brand underline-offset-4 hover:underline disabled:opacity-50 py-2";
const views = ["People", "Tracking", "Questions", "All posts"] as const;

export function AdminDiscordFeed(source: Source) {
  const query = new URLSearchParams(source).toString();
  return <Thread key={query} query={query} />;
}

function Thread({ query }: { query: string }) {
  const section = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const request = useRef<(pages: string[]) => void>(() => {});
  const [view, setView] = useState<(typeof views)[number]>("People");
  const [pages, setPages] = useState<string[]>([]);
  const [feed, setFeed] = useState<DiscordFeed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [limited, setLimited] = useState(false);

  useEffect(() => {
    // The design workspace keeps inactive tabs mounted. Only read Discord
    // while staff can see this panel. The latest page is replaced on each
    // refresh so edits and deletions are reflected without duplicate posts.
    const node = section.current!;
    let visible = false;
    let disposed = false;
    let blockedUntil = 0;
    let current: string[] = [];
    let thread = "";
    let timer: ReturnType<typeof setTimeout>;
    let pending: AbortController | null = null;
    const active = () => visible && !document.hidden && !disposed;
    function schedule(ms: number) {
      clearTimeout(timer);
      if (active()) timer = setTimeout(() => {
        setLimited(false);
        if (!current.length) void read(current);
      }, ms);
    }
    async function read(next: string[]) {
      if (!active() || pending) return;
      if (blockedUntil > Date.now()) { schedule(blockedUntil - Date.now()); return; }
      clearTimeout(timer);
      setLimited(false);
      const controller = new AbortController();
      pending = controller;
      setBusy(true);
      let delay = 30_000;
      try {
        const before = next.at(-1);
        const response = await fetch("/api/admin/discord-feed?" + query + (before ? "&before=" + encodeURIComponent(before) : ""), {
          cache: "no-store", signal: controller.signal, redirect: "error",
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 429) {
            const seconds = Number(data.retryAfter);
            delay = Math.max(1000, Math.ceil((Number.isFinite(seconds) ? seconds : 30) * 1000));
            blockedUntil = Date.now() + delay;
            setLimited(true);
          } else if (response.status < 500 || data.code === "unconfigured") {
            // A removed link, expired session or revoked permission must
            // remove the previous messages, even on an automatic refresh.
            setFeed(null);
            setUpdated("");
            setPages(current = []);
            delay = 0;
          }
          setError(data.error || "Could not load this Discord conversation.");
          return;
        }
        if (thread && data.threadId !== thread && next.length) {
          setFeed(null);
          setPages(current = []);
          setError("The linked thread changed. Refresh to load the new conversation.");
          delay = 0;
          return;
        }
        if (next !== current || thread !== data.threadId) list.current?.scrollTo(0, 0);
        thread = data.threadId;
        current = next;
        setPages(next);
        setFeed(data);
        setUpdated(clock.format(new Date()));
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("Discord could not be reached. Try refreshing this conversation.");
      } finally {
        if (pending === controller) {
          pending = null;
          if (!disposed) setBusy(false);
          if (delay && (!current.length || blockedUntil > Date.now())) schedule(delay);
        }
      }
    }
    request.current = read;
    function observe() {
      if (active()) void read(current);
      else {
        clearTimeout(timer);
        pending?.abort();
        pending = null;
        setBusy(false);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      observe();
    });
    observer.observe(node);
    document.addEventListener("visibilitychange", observe);
    return () => {
      disposed = true;
      pending?.abort();
      pending = null;
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
  }, [query]);

  const messages = feed?.messages.filter(m => view === "All posts" || (!m.bot && (
    view === "People" || (view === "Questions" ? m.text.includes("?")
      : /\b(?:tracking|shipped|ups|usps|dhl|fedex|awb)\b/i.test(m.text) || discordTracking(m.text).length > 0)
  ))) ?? [];
  const disabled = busy || limited;
  return <section ref={section} className="min-w-0 text-sm print:hidden" aria-label="Discord conversation">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <h3 className="display text-base [overflow-wrap:anywhere]">{feed?.name || "Discord conversation"}</h3>
        <p className="mt-1 text-xs text-muted">
          {feed?.archived && "Archived thread · "}
          {feed && !error && <span className="inline-block size-2 rounded-full bg-emerald-500 mr-1.5" />}
          {updated && (error ? "Last updated " : "Updated ") + updated + " ET"}
          {feed && !error && (pages.length ? " · Viewing older posts" : " · Refreshes every 30s")}
          {!feed && !error && "Loading thread…"}
        </p>
      </div>
      <div className="flex gap-4">
        <button type="button" className={action} disabled={disabled} onClick={() => request.current(pages)}>{busy ? "Checking…" : "Refresh"}</button>
        {feed && <a className={action} href={feed.threadUrl} rel="noopener noreferrer" target="_blank">Open Discord ↗</a>}
      </div>
    </div>
    {error && <p role="status" className="text-amber-400 mt-2">{error}</p>}
    {feed && <>
      {feed.notice && <p className="mt-2 text-xs text-amber-400">{feed.notice}</p>}
      <div className="flex flex-wrap gap-1 my-3" role="group" aria-label="Filter this page of Discord messages">
        {views.map(label => <button key={label} type="button" aria-pressed={label === view}
          onClick={() => { setView(label); list.current?.scrollTo(0, 0); }}
          className={"rounded-md px-2.5 py-2 text-xs font-medium " + (label === view ? "bg-foreground text-steel" : "text-muted bg-steel-2 hover:text-foreground")}>{label}</button>)}
      </div>
      <ol tabIndex={0} aria-label="Latest messages first" ref={list} className="max-h-[26rem] overflow-y-auto divide-y divide-line border-y border-line">
        {messages.map(m => <Message key={m.id} message={m} />)}
        {!messages.length && <li className="text-muted py-4">{feed.messages.length
          ? "No matches on this page. Try All posts or load older messages."
          : "No messages visible. Check the bot’s message history access if you expected posts."}</li>}
      </ol>
      <div className="flex items-center flex-wrap gap-x-4 mt-1">
        <span className="text-xs text-muted mr-auto">{messages.length} of {feed.messages.length} posts · Newest first</span>
        {pages.length > 1 && <button type="button" className={action} disabled={disabled} onClick={() => request.current([])}>Latest</button>}
        {pages.length > 0 && <button type="button" className={action} disabled={disabled} onClick={() => request.current(pages.slice(0, -1))}>Newer</button>}
        {feed.before && <button type="button" className={action} disabled={disabled} onClick={() => request.current([...pages, feed.before!])}>Older posts</button>}
      </div>
    </>}
  </section>;
}

function Message({ message: m }: { message: DiscordFeedMessage }) {
  const [copied, setCopied] = useState("");
  const initial = Array.from(m.author.trim())[0] || "#";
  const tracking = m.bot ? [] : discordTracking(m.text);
  return <li className="flex gap-3 py-3 pr-1 [overflow-wrap:anywhere]">
    <span aria-hidden className={"hidden sm:grid shrink-0 place-items-center size-8 rounded-full font-semibold " + (m.bot ? "bg-steel-2 text-muted" : "bg-brand/20 text-brand")}>{initial.toUpperCase()}</span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <strong className="font-semibold">{m.author}</strong>{m.bot && <span className="text-xs text-muted">App</span>}
        <time className="text-xs text-muted" dateTime={m.at}>{date.format(new Date(m.at))} ET{m.edited && " · Edited"}</time>
        <a className="text-xs text-brand hover:underline ml-auto" href={m.url} target="_blank" rel="noopener noreferrer" aria-label={"Open message by " + m.author + " in Discord"}>View ↗</a>
      </div>
      {m.text && <p dir="auto" className="mt-1 whitespace-pre-wrap">{m.text}</p>}
      {m.attachments.map((name, i) => <a key={i} className="mt-1 block text-xs underline text-brand" title="View attachments in Discord" href={m.url} target="_blank" rel="noopener noreferrer">{name} ↗</a>)}
      {tracking.map(({ number, carrier }) => <div key={number} className="mt-2 flex flex-wrap gap-x-3 items-baseline bg-steel-2 rounded-lg px-2.5 py-1">
        <a href={inboundTrackingUrlFor(number, carrier)} className="text-xs text-sky-400 font-medium underline underline-offset-2" target="_blank" rel="noopener noreferrer">Track {carrier} · {number} ↗</a>
        <button type="button" className={action + " ml-auto"} onClick={async () => {
          try { await navigator.clipboard.writeText(number); setCopied(number); }
          catch { setCopied("unavailable"); }
        }}>{copied === number ? "Copied" : "Copy number"}</button>
      </div>)}
      {copied === "unavailable" && <p role="status" className="text-xs text-muted">Select the number above to copy it manually.</p>}
    </div>
  </li>;
}

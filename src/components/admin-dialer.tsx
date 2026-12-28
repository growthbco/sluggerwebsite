"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AdminIcon } from "./admin-icons";
import { usePathname } from "next/navigation";
import type { Device, Call } from "@twilio/voice-sdk";

const prettyPhone = (p: string) => {
  if (!/^(?:\+?1)?\d{10}$/.test(p)) return p;
  const d = p.slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
};
const toE164 = (raw: string): string | null => {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
};

type Recent = { direction: "in" | "out"; number: string; name: string | null; at: string; durationSec: number; status: string; cole?: boolean };

const KEYS: [string, string][] = [
  ["1", ""], ["2", "ABC"], ["3", "DEF"],
  ["4", "GHI"], ["5", "JKL"], ["6", "MNO"],
  ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"],
  ["*", ""], ["0", "+"], ["#", ""],
];

/** The admin softphone: keypad + recents tabs, browser calling from
 *  (352) 414-7270 with mute, a call timer, and in-call touch tones (the
 *  keypad sends DTMF during a call, for phone menus). Other admin surfaces
 *  open it via window.dispatchEvent(new CustomEvent("slugger-dial",
 *  { detail: { phone } })). */
export function AdminDialer() {
  const pathname = usePathname();
  // The Conversations page IS the phone hub - on mobile the floating dialer
  // would sit right on top of the SEND button, so hide it there (desktop keeps
  // it; the softphone still registers for incoming calls either way).
  const onConversations = pathname === "/admin/texts";
  // The Calls page shows a recording player on each card; a floating pill would
  // sit on top of one. Hide the idle pill there (Call-back / incoming calls
  // still open the dialer). Conversations hides it on mobile only.
  const onCalls = pathname === "/admin/calls";
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"keypad" | "recents">("keypad");
  const [number, setNumber] = useState("");
  const [status, setStatus] = useState<"idle" | "connecting" | "ringing" | "in-call" | "error">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recentsError, setRecentsError] = useState(false);
  const [recents, setRecents] = useState<Recent[] | null>(null);
  const [showPadInCall, setShowPadInCall] = useState(false);
  const [incoming, setIncoming] = useState<Call | null>(null);
  const [incomingFrom, setIncomingFrom] = useState("");
  const deviceRef = useRef<Device | null>(null);
  const attempt = useRef<AbortController | null>(null);
  const callRef = useRef<Call | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Click-to-call from anywhere in the admin (texts panel, order pages).
  useEffect(() => {
    const onDial = (e: Event) => {
      const phone = (e as CustomEvent<{ phone?: string }>).detail?.phone;
      if (!phone || attempt.current || callRef.current) return;
      setOpen(true);
      setTab("keypad");
      setNumber(prettyPhone(phone));
    };
    window.addEventListener("slugger-dial", onDial);
    return () => window.removeEventListener("slugger-dial", onDial);
  }, []);

  useEffect(() => () => { attempt.current?.abort(); deviceRef.current?.destroy(); if (timerRef.current) clearInterval(timerRef.current); }, []);

  async function getDevice(): Promise<Device> {
    if (deviceRef.current) return deviceRef.current;
    const res = await fetch("/api/admin/voice/token");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Softphone unavailable");
    const { Device } = await import("@twilio/voice-sdk");
    const device = new Device(data.token, { logLevel: "error" });
    device.on("tokenWillExpire", async () => {
      try {
        const r = await fetch("/api/admin/voice/token");
        const d = await r.json();
        if (r.ok) device.updateToken(d.token);
      } catch {}
    });
    device.on("incoming", (call: Call) => {
      setIncoming(call);
      const source = call.customParameters?.get("OriginalCaller") ?? call.parameters.From;
      setIncomingFrom(source && /^\+[1-9]\d{7,14}$/.test(source) && source !== "+13524147270" ? source : "");
      setOpen(true);
      const clear = () => { setIncoming(null); setIncomingFrom(""); };
      call.on("cancel", clear); // caller hung up, or the cell answered first
      call.on("reject", clear);
      call.on("disconnect", () => { clear(); resetCallState(); });
      call.on("accept", () => { clear(); setStatus("in-call"); startTimer(); });
    });
    deviceRef.current = device;
    return device;
  }

  function startTimer() {
    setSeconds(0);
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }
  function stopTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }
  function resetCallState() {
    attempt.current = null;
    setStatus("idle");
    setMuted(false);
    setShowPadInCall(false);
    stopTimer();
    callRef.current = null;
  }

  // Register on load so INCOMING calls to (352) 414-7270 ring here too -
  // the browser and the forward phone ring together; first answer wins.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const device = await getDevice();
        if (!cancelled) await device.register();
      } catch {
        // No session / softphone off - stay quiet, calls still hit the cell.
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load call history when the Recents tab opens.
  useEffect(() => {
    if (!open || tab !== "recents") return;
    const controller = new AbortController();
    fetch("/api/admin/voice/recents", { signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw new Error("History unavailable");
        const data = await r.json();
        if (!controller.signal.aborted) { setRecentsError(false); setRecents(data.calls ?? []); }
      })
      .catch(() => { if (!controller.signal.aborted) { setRecentsError(true); setRecents([]); } });
    return () => controller.abort();
  }, [open, tab]);

  async function dial(target?: string) {
    if (incoming || callRef.current || attempt.current) return;
    const to = toE164(target ?? number);
    if (!to) { setError("Enter a valid 10-digit US number."); return; }
    if (target) setNumber(prettyPhone(target));
    setError("");
    setTab("keypad");
    setStatus("connecting");
    const pending = new AbortController();
    attempt.current = pending;
    try {
      const check = await fetch("/api/admin/voice/check", {
        signal: pending.signal, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: to }),
      });
      const permission = await check.json();
      if (!check.ok || permission.ok !== true) throw new Error(permission.error || "Unable to verify calling permission.");
      if (pending.signal.aborted) return;
      const device = await getDevice();
      if (pending.signal.aborted) return;
      const call = await device.connect({ params: { To: to } });
      if (pending.signal.aborted) { call.disconnect(); return; }
      callRef.current = call;
      setStatus("ringing");
      call.on("accept", () => { setStatus("in-call"); startTimer(); });
      call.on("disconnect", resetCallState);
      call.on("cancel", resetCallState);
      call.on("error", (e: Error) => { resetCallState(); setStatus("error"); setError(e.message); });
    } catch (e) {
      if (pending.signal.aborted) return;
      attempt.current = null;
      setStatus("error");
      setError(e instanceof Error ? e.message : "Could not start the call");
    }
  }

  // Only the explicit Calls-page action starts a call. Other screens retain
  // their existing prefill-only slugger-dial behavior.
  const quickCallback = useEffectEvent((phone: string) => {
    if (!onCalls || !/^\+1\d{10}$/.test(phone)) return;
    setOpen(true);
    void dial(phone);
  });
  useEffect(() => {
    const callback = (event: Event) => {
      const phone = (event as CustomEvent<{ phone?: string }>).detail?.phone;
      if (phone) quickCallback(phone);
    };
    window.addEventListener("slugger-callback", callback);
    return () => window.removeEventListener("slugger-callback", callback);
  }, []);

  function hangUp() {
    attempt.current?.abort();
    callRef.current?.disconnect();
    deviceRef.current?.disconnectAll();
    resetCallState();
  }

  function pressKey(k: string) {
    if (inCall && callRef.current) {
      // Mid-call: send touch tones for phone menus ("press 2 for...").
      callRef.current.sendDigits(k);
      setNumber((n) => n + k); // show what was sent
    } else {
      setNumber((n) => (n.replace(/\D/g, "").length >= 11 ? n : n + k));
    }
  }

  function answerIncoming() {
    if (!incoming) return;
    attempt.current?.abort();
    callRef.current = incoming;
    setNumber(prettyPhone(incomingFrom));
    setTab("keypad");
    incoming.accept();
  }
  function declineIncoming() {
    incoming?.reject(); // browser declines; the cell keeps ringing
    setIncoming(null);
    setIncomingFrom("");
  }

  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const inCall = status === "in-call" || status === "ringing" || status === "connecting";
  const fmtAgo = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const fmtDur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

  return (
    <div data-admin-dialer={open ? "open" : "closed"} className={`fixed bottom-4 right-4 z-50 ${!open ? (onCalls ? "hidden" : onConversations ? "hidden lg:block" : "") : ""}`}>
      {open ? (
        <div className="w-[min(20rem,calc(100vw-1.5rem))] border border-line bg-steel shadow-2xl rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 bg-background/60 border-b border-line">
            <span className="display text-sm text-foreground">📞 Dialer</span>
            <span className="flex items-center gap-2">
              {!incoming && <span className="text-[11px] text-muted">Shop line · (352) 414-7270</span>}
              <button type="button" onClick={() => { if (!inCall) setOpen(false); }} className={`text-muted hover:text-foreground text-lg leading-none ${inCall ? "opacity-30" : ""}`} aria-label="Close">×</button>
            </span>
          </div>

          {incoming && (
            <div className="px-4 py-4 bg-green-500/10 border-b border-green-500/40 text-center space-y-3">
              <p className="display text-foreground animate-pulse">📳 Incoming call</p>
              <p className="text-lg text-foreground tracking-wide">{prettyPhone(incomingFrom) || "Unknown"}</p>
              <div className="flex gap-2">
                <button type="button" onClick={answerIncoming} className="flex-1 display text-sm py-2.5 rounded-lg bg-green-500 hover:bg-green-600 text-white">
                  📞 Answer
                </button>
                <button type="button" onClick={declineIncoming} className="flex-1 display text-sm py-2.5 rounded-lg bg-red-500/80 hover:bg-red-600 text-white">
                  Decline
                </button>
              </div>
              <p className="text-[11px] text-muted">Your cell is ringing too - first answer wins.</p>
            </div>
          )}
          {!inCall && !incoming && (
            <div className="flex border-b border-line">
              {(["keypad", "recents"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => { if (t !== tab) setRecents(null); setTab(t); }}
                  className={`flex-1 display text-xs uppercase tracking-wide py-2 ${tab === t ? "text-brand border-b-2 border-brand" : "text-muted hover:text-foreground"}`}
                >
                  {t === "keypad" ? "Keypad" : "Recents"}
                </button>
              ))}
            </div>
          )}

          {tab === "recents" && !inCall ? (
            <div className="max-h-80 overflow-y-auto">
              {recents === null && <p className="px-4 py-6 text-sm text-muted text-center">Loading call history…</p>}
              {recents?.length === 0 && <p className="px-4 py-6 text-sm text-muted text-center">{recentsError ? "History unavailable. Reopen Recents to retry." : "No recent calls available."}</p>}
              {recents?.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => dial(r.number)}
                  title="Call back"
                  className="w-full text-left px-4 py-2.5 border-b border-line/60 last:border-b-0 hover:bg-brand/10 flex items-center justify-between gap-2"
                >
                  <span className="min-w-0">
                    <span className="block text-sm text-foreground truncate">
                      {r.direction === "out" ? "↗" : r.status === "no-answer" || r.status === "busy" ? "↙ ✗" : "↙"} {r.name ?? prettyPhone(r.number)}
                    </span>
                    <span className="block text-[11px] text-muted">
                      {r.cole && "Cole · "}{r.name ? `${prettyPhone(r.number)} · ` : ""}{fmtAgo(r.at)}{r.durationSec > 0 ? ` · ${fmtDur(r.durationSec)}` : r.status === "no-answer" ? " · missed" : ""}
                    </span>
                  </span>
                  <span className="text-brand text-sm font-semibold shrink-0">Call back</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="p-4 space-y-3">
              <div className="relative">
                <input
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !inCall) dial(); }}
                  placeholder="(000) 000-0000"
                  inputMode="tel"
                  disabled={inCall}
                  className="w-full bg-background border border-line px-3 py-2.5 pr-9 text-lg text-foreground text-center tracking-wide placeholder:text-muted/50 focus:border-brand focus:outline-none disabled:opacity-60"
                />
                {!inCall && number && (
                  <button type="button" onClick={() => setNumber((n) => n.slice(0, -1))} onDoubleClick={() => setNumber("")} title="Backspace (double-click to clear)"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-foreground">⌫</button>
                )}
              </div>

              <div className="text-center text-xs text-muted min-h-4">
                {status === "connecting" && "Connecting…"}
                {status === "ringing" && "Ringing…"}
                {status === "in-call" && <span className="text-green-400 display">● In call · {mmss}{muted ? " · muted" : ""}</span>}
                {(status === "error" || (status === "idle" && error)) && <span className="text-red-400">{error}</span>}
              </div>

              {(!inCall || showPadInCall) && (
                <div className="grid grid-cols-3 gap-1.5">
                  {KEYS.map(([k, letters]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      className="rounded-lg border border-line bg-background py-2.5 hover:border-brand/50 hover:bg-brand/5 active:bg-brand/15"
                    >
                      <span className="block text-lg leading-none text-foreground">{k}</span>
                      <span className="block text-[9px] tracking-[0.2em] text-muted h-2.5">{letters}</span>
                    </button>
                  ))}
                </div>
              )}

              {inCall ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { callRef.current?.mute(!muted); setMuted(!muted); }}
                    className={`flex-1 display text-sm py-2.5 rounded-lg border ${muted ? "bg-amber-500/20 border-amber-500/60 text-amber-300" : "border-line text-foreground hover:border-brand/50"}`}
                  >
                    {muted ? "🔇 Unmute" : "🎙 Mute"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPadInCall((v) => !v)}
                    title="Touch tones for phone menus"
                    className={`display text-sm px-3 py-2.5 rounded-lg border ${showPadInCall ? "border-brand text-brand bg-brand/10" : "border-line text-foreground hover:border-brand/50"}`}
                  >
                    #
                  </button>
                  <button type="button" onClick={hangUp} className="flex-1 display text-sm py-2.5 rounded-lg bg-red-500 hover:bg-red-600 text-white">
                    ⏹ End
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => dial()} disabled={!number.trim()} className="w-full display text-sm py-3 rounded-lg bg-brand hover:bg-brand-dark text-on-brand disabled:opacity-50">
                  📞 Call
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          aria-label="Dialer"
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 border border-brand/50 bg-steel text-brand display text-sm px-4 py-2.5 rounded-full shadow-xl hover:bg-brand/10"
        >
          <span aria-hidden="true"><AdminIcon name="phone" className="size-4" /></span> <span>Dialer</span>
        </button>
      )}
    </div>
  );
}

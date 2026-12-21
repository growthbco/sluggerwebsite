"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shopDate, shopMinute, smsTimeLabel } from "@/lib/sms-time";
import { useThreadState } from "./use-thread-state";

const endpoint = "/api/admin/sms/scheduled";
type Slot = { id: string; sendAt: string };
type Item = {
  id: string; phone: string; body: string; mediaUrls: string[]; staff: string;
  sendAt: string; status: "pending" | "sending" | "failed" | "unknown"; detail: string | null;
};

function tomorrowMorning() {
  const day = new Date(shopMinute(new Date()).slice(0, 10) + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10) + "T09:00";
}

// Keep the intent to schedule even if the time field is cleared or becomes
// invalid. Neither keyboard shortcuts nor a failed request can fall back to Send.
export function useSmsSchedule(key: string) {
  const [slot, setSlot] = useThreadState<Slot | null>(key, null);
  const [version, refresh] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!slot) return;
    const update = () => setNow(Date.now());
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [slot]);
  const at = slot && shopDate(slot.sendAt);
  const valid = !slot || Boolean(at && at.getTime() > now);

  async function enqueue(message: { phone: string; body: string; mediaUrls: string[]; name?: string; wordingReviewed?: boolean }) {
    if (!slot || !at || at.getTime() <= Date.now()) throw Error("Choose a future Eastern time.");
    const res = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...message, channel: "sms", ...slot }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    refresh(v => v + 1);
    if (!res?.ok || data?.scheduled?.id !== slot.id) {
      throw Error(data?.error || "Couldn’t confirm scheduling. Check Scheduled texts before trying again.");
    }
    setSlot(null);
    return data.scheduled as { id: string; phone: string; sendAt: string };
  }

  return { slot, setSlot, now, valid, enqueue, version, label: at ? smsTimeLabel(at) : "" };
}

export function SmsSchedule({ schedule, disabled, phone, onChoose }: {
  schedule: ReturnType<typeof useSmsSchedule>; disabled: boolean; phone: string; onChoose?: () => void;
}) {
  const { slot, setSlot, version, valid } = schedule;
  const [items, setItems] = useState<Item[]>([]);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const counter = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++counter.current;
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!Array.isArray(data.messages)) throw Error();
      if (seq !== counter.current) return;
      setItems(data.messages);
      setEnabled(data.enabled);
      setFailed(false);
    } catch {
      if (seq === counter.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(reload, 0);
    const poll = setInterval(() => { if (!document.hidden) void reload(); }, 30000);
    return () => { clearTimeout(timer); clearInterval(poll); };
  }, [reload, version]);

  async function remove(id: string, action: "cancel" | "dismiss") {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const res = await fetch(endpoint, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!res.ok) throw Error();
    } catch {
      setActionError("Couldn’t confirm the change. Check the current status.");
    } finally {
      await reload();
      setBusy(false);
    }
  }

  const digits = phone.replace(/\D/g, "").slice(-10);
  const next = items.find(item => item.status === "pending" && item.phone.endsWith(digits) && digits.length === 10);
  const alerts = items.filter(item => item.detail).length;
  return (
    <div className="my-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <button type="button" aria-pressed={!!slot} disabled={disabled || (!slot && enabled === false)}
        className="min-h-8 rounded-lg border border-line px-2 font-medium aria-pressed:border-brand aria-pressed:bg-brand/10"
        onClick={() => {
          onChoose?.();
          setSlot(slot ? null : { id: crypto.randomUUID(), sendAt: tomorrowMorning() });
        }}>{slot ? "Switch to send now" : "Send later"}</button>
      <button type="button" className="min-h-8 px-1 text-muted hover:underline"
        onClick={() => { setActionError(""); modal.current?.showModal(); void reload(); }}>
        Scheduled texts{items.length > 0 ? " (" + items.length + ")" : ""}
        {alerts > 0 && <span className="text-red-500"> · {alerts} to review</span>}
        {failed && " · Retry"}
      </button>
      {slot && <label className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
        Eastern time
        <input type="datetime-local" required disabled={disabled} aria-invalid={!valid}
          className="min-h-9 min-w-0 max-w-full rounded-lg border border-line bg-background px-2 text-sm text-foreground"
          min={shopMinute(new Date(schedule.now + 60000))} value={slot.sendAt}
          onChange={e => setSlot({ ...slot, sendAt: e.target.value })} />
      </label>}
      {slot && !valid && <span role="alert" className="text-red-500">Choose a future Eastern time outside the clock change.</span>}
      {enabled === false && <span role="status" className="text-muted">Scheduling is disabled.</span>}
      {next && <span role="status" className="w-full text-muted">Scheduled for this number · {smsTimeLabel(new Date(next.sendAt))}</span>}

      <dialog ref={modal} aria-label="Scheduled texts"
        className="m-auto max-h-[85dvh] w-[min(32rem,94vw)] overflow-auto rounded-2xl border border-line bg-steel p-4 text-sm text-foreground shadow-xl backdrop:bg-black/50">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Scheduled texts</h2>
          <button type="button" className="rounded-lg border border-line px-3 py-2" onClick={() => modal.current?.close()}>Close</button>
        </div>
        <p className="my-2 text-xs text-muted">Eastern time · Messages over 15 minutes late are held for review.</p>
        {actionError && <p role="alert">{actionError}</p>}
        {failed ? <button type="button" onClick={reload}>Couldn’t refresh. Retry</button> :
          !items.length && <p className="py-4">No scheduled texts.</p>}
        {items.map(item => (
          <article key={item.id} className="space-y-2 border-t border-line py-3">
            <p className="font-semibold">{item.phone} · {smsTimeLabel(new Date(item.sendAt))}</p>
            <p className="whitespace-pre-wrap wrap-anywhere">{item.body}</p>
            {item.mediaUrls.map((url, index) => <a key={index} className="mr-3 inline-block text-brand underline"
              href={url} target="_blank" rel="noopener noreferrer">Image {index + 1}</a>)}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>{item.staff} · {item.detail || (item.status === "sending" ? "Sending…" : "Pending")}</span>
              {item.status !== "sending" && <button type="button" disabled={busy}
                className="rounded-lg border border-line px-3 py-2"
                onClick={() => remove(item.id, item.status === "pending" ? "cancel" : "dismiss")}>
                {item.status === "pending" ? "Cancel send" : "Dismiss"}
              </button>}
            </div>
          </article>
        ))}
      </dialog>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { designerInstructions, priorityLabels, type DesignerPriority, type DesignerSchedule } from "@/lib/designer-schedule";
import css from "./designer-schedule-panel.module.css";

const endpoint = "/api/admin/designer-schedule";
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const priorities: DesignerPriority[] = ["priority", "rush", "standard", "pending"];

export function designerRank(schedule?: DesignerSchedule) {
  // An unapproved expedited request stays in the normal artwork queue.
  return schedule?.priority === "priority" ? 0 : schedule?.priority === "rush" ? 1 : 2;
}

export function DesignerPriorityBadge({ schedule }: { schedule?: DesignerSchedule }) {
  if (!schedule) return null;
  return <span className={css.badge} data-priority={schedule.priority} title="Designer priority">
    {priorityLabels[schedule.priority]}
  </span>;
}

export function DesignerDeadlines({ schedule }: { schedule: DesignerSchedule }) {
  return <dl className={css.dates}>
    <div><dt>Mockup due</dt><dd>{schedule.mockupDue ? day.format(new Date(schedule.mockupDue)) : "Not set"}</dd></div>
    <div><dt>Print files due</dt><dd>{schedule.printFilesDue ? day.format(new Date(schedule.printFilesDue)) : "Not set"}</dd></div>
  </dl>;
}

type Props = {
  schedule?: DesignerSchedule;
  readOnly: boolean;
} & ({ teamOrderId: string; designRequestId?: never } | { designRequestId: string; teamOrderId?: never });

type Draft = Pick<DesignerSchedule, "override" | "mockupDue" | "printFilesDue" | "version">;
type Notice = { text: string; action?: "reload" | "retry" | "correct" };

export function DesignerSchedulePanel({ schedule: initial, readOnly, teamOrderId, designRequestId }: Props) {
  const router = useRouter();
  // Display the saved values immediately while the queue refreshes. A later
  // server update supersedes this local copy without overwriting an open draft.
  const [saved, setSaved] = useState<{ previous?: string; value: DesignerSchedule }>();
  const schedule = saved && saved.previous === initial?.version ? saved.value : initial;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const id: Record<string, string> = teamOrderId ? { teamOrderId } : { designRequestId: designRequestId! };

  async function update(values?: Draft) {
    if (busy) return;
    setBusy(true);
    try {
      const response = values ? await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...id, priority: values.override, mockupDue: values.mockupDue,
          printFilesDue: values.printFilesDue, version: values.version }),
      }) : await fetch(endpoint + "?" + new URLSearchParams(id), { cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.schedule) {
        setNotice({ text: result.error || "Couldn’t update the schedule.", action: response.status === 409 || response.status >= 500 || !values ? "reload" : "correct" });
        return;
      }
      const next: DesignerSchedule = result.schedule;
      setSaved({ previous: initial?.version, value: next });
      const retry = values && next.discordLinked && !result.synced;
      setDraft(retry ? next : null);
      setNotice(values ? { text: result.message, action: retry ? "retry" : undefined } : undefined);
      router.refresh();
    } catch {
      setNotice({ text: "Couldn’t confirm the schedule. Reload to check the latest values.", action: "reload" });
    } finally {
      setBusy(false);
    }
  }

  const conflict = draft && (draft.version !== schedule?.version || notice?.action === "reload");
  const invalid = draft?.mockupDue && draft.printFilesDue && draft.printFilesDue < draft.mockupDue;
  function change(fields: Partial<Draft>) {
    if (draft) setDraft({ ...draft, ...fields });
    if (!conflict) setNotice(undefined);
  }

  return <section className={css.panel} aria-label="Designer schedule">
    <div className={css.head}>
      <h3>Designer schedule</h3>
      {!draft && <DesignerPriorityBadge schedule={schedule} />}
      {schedule && !readOnly && !draft && <button className={css.edit} type="button" aria-label="Edit designer schedule"
        onClick={() => { setDraft(schedule); setNotice(undefined); }}>Edit</button>}
    </div>
    {!schedule ? <p>Schedule unavailable.</p> : !draft && <>
      <DesignerDeadlines schedule={schedule} />
      {(readOnly || schedule.priority === "pending") && <p>{designerInstructions[schedule.priority]}</p>}
    </>}
    {draft && schedule && <form onSubmit={event => {
      event.preventDefault();
      if (!invalid && !conflict) void update(draft);
    }}>
      <fieldset disabled={busy || !!conflict}>
        <label>Designer priority
          <select value={draft.override ?? ""} onChange={event => change({ override: (event.target.value || null) as DesignerPriority | null })}>
            <option value="">Automatic · {priorityLabels[schedule.automatic]}</option>
            {priorities.map(priority => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
          </select>
        </label>
        <p>{designerInstructions[draft.override ?? schedule.automatic]}</p>
        <div className={css.pickers}>
          <label>Mockup due<input type="date" value={draft.mockupDue ?? ""}
            onChange={event => change({ mockupDue: event.target.value || null })} /></label>
          <label>Print files due<input type="date" value={draft.printFilesDue ?? ""}
            onChange={event => change({ printFilesDue: event.target.value || null })} /></label>
        </div>
      </fieldset>
      {invalid && <p role="alert">Print files must be due on or after the mockup.</p>}
      {schedule.linked && <p>Shared with {schedule.linkedReference || (teamOrderId ? "the linked design" : "the original order")}. Reorders have their own schedules.</p>}
      <p>{schedule.discordLinked ? "Saving updates Discord and alerts the designer when priority or deadlines change." : "No Discord thread linked yet."}</p>
      <p>Internal scheduling only. Pricing, customer delivery dates and print approval stay unchanged.</p>
      <div className={css.actions}>
        {!conflict && <button type="submit" disabled={busy || !!invalid}>{busy ? "Saving…" : notice?.action === "retry" ? "Retry Discord" : schedule.discordLinked ? "Save & update Discord" : "Save schedule"}</button>}
        <button type="button" disabled={busy} onClick={() => { setDraft(null); if (notice?.action === "correct") setNotice(undefined); }}>
          {notice?.action === "retry" ? "Close" : "Cancel"}
        </button>
      </div>
    </form>}
    {notice && <p role={notice.action ? "alert" : "status"}>{notice.text}</p>}
    {conflict && notice?.action !== "reload" && <p role="alert">The schedule changed. Reload before editing.</p>}
    {(!schedule || conflict || (!draft && notice?.action === "reload")) && <button className={css.reload} type="button" disabled={busy}
      onClick={() => void update()}>{busy ? "Loading…" : draft ? "Discard draft & reload" : "Reload schedule"}</button>}
  </section>;
}

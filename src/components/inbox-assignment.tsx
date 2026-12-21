"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import type { AssignmentBoard, AssignmentResult, InboxAssignment, InboxChannel } from "@/lib/inbox-assignments";

// A delayed poll cannot roll back an assignment saved while it was in flight.
export function useInboxList<T>(channel: InboxChannel) {
  const [rows, setRows] = useState<T[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [assignments, setAssignments] = useState<AssignmentResult>();
  const reads = useRef(0);
  const reload = useCallback(async () => {
    const read = ++reads.current;
    try {
      const sms = channel === "sms";
      const response = await fetch(sms ? "/api/admin/sms" : "/api/admin/emails");
      const data = await response.json();
      if (read !== reads.current) return;
      if (!response.ok) { setState("error"); return; }
      setRows((sms ? data.conversations : data.threads) ?? []);
      setAssignments(data.assignments);
      setState("ready");
    } catch { if (read === reads.current) setState("error"); }
  }, [channel]);

  function onSave(id: string, saved: InboxAssignment) {
    reads.current++;
    setAssignments(previous => previous && "byThread" in previous
      ? { ...previous, byThread: { ...previous.byThread, [id]: saved } } : previous);
  }
  return { rows, assignments, reload, onSave, state };
}

export type WorkFilter = "mine" | "due";

export function assignmentView(board: AssignmentResult | undefined, openIds: string[]) {
  const data = board && "byThread" in board ? board : null;
  function matches(id: string, filter: string) {
    const item = data?.byThread[id];
    if (filter === "mine") return Boolean(item?.assignee && item.assignee === data?.viewer);
    if (filter === "due") return Boolean(item?.due && data && item.due <= data.today);
    return true;
  }
  const mine = openIds.filter(id => matches(id, "mine")).length;
  const due = openIds.filter(id => matches(id, "due")).length;
  return {
    matches,
    mine: mine ? `Mine · ${mine}` : "Mine",
    due: due ? `Due · ${due}` : "Due",
    compare: (a: string, b: string) =>
      (data?.byThread[a]?.due ?? "").localeCompare(data?.byThread[b]?.due ?? ""),
  };
}

function summary(board: AssignmentBoard, item?: InboxAssignment) {
  const owner = item?.assignee ? board.people[item.assignee] ?? "Inactive account" : "Unassigned";
  if (!item?.due) return owner;
  const formatted = new Date(item.due + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short", day: "numeric", timeZone: "UTC",
    year: item.due.slice(0, 4) === board.today.slice(0, 4) ? undefined : "numeric",
  });
  const date = item.due === board.today ? "Due today" :
    item.due < board.today ? "Overdue · " + formatted : "Due " + formatted;
  return owner + " · " + date;
}

export function AssignmentLabel({ board, id }: { board?: AssignmentResult; id: string }) {
  if (!board || "error" in board) return null;
  const item = board.byThread[id];
  if (!item?.assignee && !item?.due) return null;
  return <span className={`mt-1 block truncate pr-5 text-xs ${item.due && item.due <= board.today ? "font-semibold text-brand" : "text-muted"}`}>
    {summary(board, item)}
  </span>;
}

type EditorProps = {
  channel: InboxChannel;
  id: string;
  restricted: boolean;
  board: AssignmentResult;
  reload: () => Promise<void>;
  onSave: (id: string, saved: InboxAssignment) => void;
};

export function AssignmentEditor({ channel, id, restricted, board, reload, onSave }: EditorProps) {
  const [draft, setDraft] = useState<{ assignee: string; due: string; revision: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if ("error" in board) return null;
  const item = board.byThread[id];
  const editable = !restricted || !item?.assignee || item.assignee === board.viewer;
  const stale = draft && draft.revision !== (item?.revision ?? null);
  const begin = () => {
    setError("");
    setDraft({ assignee: item?.assignee ?? "", due: item?.due ?? "", revision: item?.revision ?? null });
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving || stale || !editable) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/inbox-assignments", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, thread: id, revision: draft.revision,
          due: draft.due || null, assignee: draft.assignee || null }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) await reload();
        throw Error(result.error ?? "Unable to save assignment.");
      }
      onSave(id, result);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  const control = "w-full min-w-0 rounded-md border border-line bg-background px-2 py-1.5 text-sm text-foreground";
  return <div className="shrink-0 border-b border-line px-3 py-1.5 text-xs">
    <div className="flex min-w-0 items-center justify-between gap-2">
      <span className="truncate text-muted" title={summary(board, item)}>{summary(board, item)}</span>
      {editable && !draft && <button className="shrink-0 py-1 text-brand hover:underline" type="button" onClick={begin}>
        Assign / follow up
      </button>}
    </div>
    {draft && <form onSubmit={save} className="mt-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="grid min-w-0 gap-1">Assigned to
          <select className={control} value={draft.assignee} disabled={saving}
            onChange={e => setDraft({ ...draft, assignee: e.target.value })}>
            <option value="">Unassigned</option>
            {draft.assignee && !board.people[draft.assignee] && <option disabled value={draft.assignee}>Inactive account</option>}
            {Object.entries(board.people).map(([key, name]) => !restricted || key === board.viewer
              ? <option key={key} value={key}>{name}{key === board.viewer ? " (me)" : ""}</option> : null)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">Follow up (ET)
          <input className={control} type="date" value={draft.due} disabled={saving}
            onChange={e => setDraft({ ...draft, due: e.target.value })}/>
        </label>
      </div>
      {stale ? <p role="alert" className="mt-2">Changed by another teammate. {editable &&
        <button type="button" className="text-brand hover:underline" onClick={begin}>Load their changes</button>}</p>
        : error && <p role="alert" className="mt-2 text-red-500">{error}</p>}
      <div className="mt-1 flex items-center justify-end gap-3">
        {draft.due && <button type="button" className="mr-auto py-2 text-muted hover:underline" disabled={saving}
          onClick={() => setDraft({ ...draft, due: "" })}>Clear date</button>}
        <button type="button" className="py-2" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
        <button type="submit" className="rounded-md bg-brand px-3 py-1.5 text-on-brand disabled:opacity-50"
          disabled={saving || Boolean(stale) || !editable}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>}
  </div>;
}

export type Leg = {
  sid: string; parent_call_sid?: string | null; direction: string; from: string; to: string;
  status: string; duration: string | number | null; start_time: string | null;
};
export type Recording = { sid: string; call_sid: string; duration: string | number | null };
export const unsuccessful = ["no-answer", "busy", "failed", "canceled"];
const pending = ["queued", "initiated", "ringing", "in-progress"];
export type Result = "Answered" | "Missed" | "Busy" | "Failed" | "Canceled" | "No answer" | "In progress" | "Unverified";

export function callPhone(raw: string | undefined | null) {
  if (!raw || !/^\+?[\d ().-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return digits.length === 10 && !raw.startsWith("+") ? "+1" + digits : null;
}

function terminal(status: string, inbound: boolean): Result {
  if (status === "completed") return "Answered";
  if (pending.includes(status)) return "In progress";
  if (!unsuccessful.includes(status)) return "Unverified";
  if (inbound) return "Missed";
  return status === "busy" ? "Busy" : status === "failed" ? "Failed" : status === "canceled" ? "Canceled" : "No answer";
}

// A greeting can complete the parent without a bridge. Both the browser and
// phone ring. A canceled sibling alone cannot establish a missed call.
export function classify(parent: Leg, legs: Leg[], inbound: boolean, dialStatus?: string): Result {
  if (inbound && dialStatus) return terminal(dialStatus, true);
  if (pending.includes(parent.status)) return "In progress";
  if (legs.some(l => l.status === "completed")) return "Answered";
  if (legs.some(l => pending.includes(l.status))) return "In progress";
  if (unsuccessful.includes(parent.status)) return terminal(parent.status, inbound);
  if (legs.length && legs.every(l => unsuccessful.includes(l.status))) {
    if (!inbound) return terminal(legs[0].status, false);
    if (legs.some(l => l.to?.startsWith("client:")) && legs.some(l => callPhone(l.to))) return "Missed";
  }
  if (!inbound && !parent.from?.startsWith("client:") && parent.direction === "outbound-api")
    return terminal(parent.status, false);
  return "Unverified";
}

export function consolidate(calls: Leg[], recordings: Recording[], results: Map<string, string>) {
  const children = new Map<string, Leg[]>();
  const audio = new Map(recordings.map(r => [r.call_sid, r]));
  for (const leg of calls) {
    const id = leg.parent_call_sid;
    if (!id) continue;
    const group = children.get(id) ?? [];
    group.push(leg);
    children.set(id, group);
  }
  return calls.filter(c => !c.parent_call_sid).map(c => {
    const legs = children.get(c.sid) ?? [];
    const browser = c.from?.startsWith("client:");
    const inbound = c.direction === "inbound" && !browser;
    const target = browser ? legs.find(l => callPhone(l.to))?.to : inbound ? c.from : c.to;
    const recording = audio.get(c.sid) ?? legs.map(l => audio.get(l.sid)).find(Boolean);
    return {
      sid: c.sid, inbound, phone: callPhone(target), status: classify(c, legs, inbound, results.get(c.sid)),
      time: c.start_time && Number.isFinite(Date.parse(c.start_time)) ? new Date(c.start_time).toISOString() : null,
      durationSec: Number(c.duration) || 0, recordingSid: recording?.sid ?? null,
      recordingSec: Number(recording?.duration) || 0,
    };
  });
}
export type HistoryRow = ReturnType<typeof consolidate>[number] & {
  // Undefined for ordinary calls, null for a Cole call without caller ID.
  coleFrom?: string | null;
};

export const outcomes = [
  { value: "callback", label: "Needs callback" },
  { value: "no_answer", label: "No answer" },
  { value: "voicemail", label: "Left voicemail" },
  { value: "spoke_follow_up", label: "Spoke — call again" },
  { value: "sent_link", label: "Sent link" },
  { value: "needs_gary", label: "Needs Gary" },
  { value: "completed", label: "Done / converted" },
  { value: "not_interested", label: "Not interested" },
  { value: "do_not_call", label: "Do not call" },
] as const;
export type Outcome = typeof outcomes[number]["value"];
export const needsNext = new Set<string>(["no_answer", "voicemail", "spoke_follow_up", "sent_link"]);

export type FollowState = {
  doNotCallAt: Date | null; followUpUpdatedAt: Date | null; followUpStatus: string | null;
  callOutcome: string | null; nextFollowUpAt: Date | null;
};
export function blocked(c?: Pick<FollowState, "doNotCallAt" | "followUpStatus">) {
  return Boolean(c?.doNotCallAt || c?.followUpStatus === "do_not_call");
}

export function callbackState(c?: FollowState, missed?: Date) {
  if (blocked(c)) return "Do not call";
  if (c?.followUpStatus === "needs_gary") return "Needs Gary";
  if (missed && (!c?.followUpUpdatedAt || missed > c.followUpUpdatedAt)) return "Needs callback";
  if (c?.followUpStatus === "archived") return "Archived";
  if (c?.followUpStatus === "closed") return "Resolved";
  switch (c?.callOutcome) {
    case "callback": case "restore": return "Needs callback";
    case "no_answer": case "voicemail": return "Attempted";
    case "spoke_follow_up": return "Contacted";
    case "sent_link": return "Sent link";
    default: return c?.nextFollowUpAt ? "Scheduled" : null;
  }
}

export function matchesSearch(query: string, phone: string | null, text: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (/^[+\d ().-]+$/.test(q) && /\d/.test(q)) {
    const digits = q.replace(/\D/g, "");
    const term = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
    return Boolean(phone && (phone.startsWith("+1") ? phone.slice(2).includes(term) : phone.slice(1).includes(digits)));
  }
  return text.toLowerCase().includes(q);
}

import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { adminUsers, inboxAssignments } from "@/db/schema";
import type { AdminSession } from "@/lib/admin-auth";

export type InboxChannel = "sms" | "email";
export type InboxAssignment = { assignee: string | null; due: string | null; revision: string };
export type AssignmentBoard = {
  today: string;
  viewer: string;
  people: Record<string, string>;
  byThread: Record<string, InboxAssignment>;
};
export type AssignmentResult = AssignmentBoard | { error: string };

export function shopDate(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(now);
}

// The signed session contains a role and a display name, not a user id.
// Store the stable account id, and never guess which login owns a duplicate name.
export async function assignmentStaff(session: AdminSession) {
  const users = await getDb()
    .select({ id: adminUsers.id, name: adminUsers.name, role: adminUsers.role })
    .from(adminUsers)
    .where(and(eq(adminUsers.active, true), inArray(adminUsers.role, ["owner", "staff", "designer"])))
    .orderBy(adminUsers.name);
  users.unshift({ id: "owner", name: "Gary", role: "owner" }); // built-in login
  const matches = users.filter(u => u.name === session.name && u.role === session.role);
  if (matches.length !== 1) return null;
  const people = Object.fromEntries(users.map(u => {
    const duplicate = users.some(other => other.id !== u.id && other.name === u.name);
    return [u.id, duplicate ? `${u.name} (${u.role} · ${u.id.slice(0, 5)})` : u.name];
  }));
  return { viewer: matches[0].id, people };
}

// Keep messaging functional during migration rollout, including polling old tabs.
export async function loadAssignments(channel: InboxChannel, session: AdminSession): Promise<AssignmentResult> {
  try {
    const table = inboxAssignments;
    const [staff, rows] = await Promise.all([
      assignmentStaff(session),
      getDb().select({
        thread: table.thread, assignee: table.assignee, due: table.due, revision: table.revision,
      }).from(table).where(eq(table.channel, channel)),
    ]);
    if (!staff) return { error: "Assignments need a unique, active staff login." };
    const byThread = Object.fromEntries(rows.map(({ thread, ...value }) => [thread, value]));
    return { ...staff, today: shopDate(), byThread };
  } catch (error) {
    // Do not log database parameters, which may contain customer details.
    const code = (error as { cause?: { code?: string } })?.cause?.code;
    if (code !== "42P01") console.error("Inbox assignments unavailable", code ?? "unknown");
    return { error: "Assignments temporarily unavailable. Messaging still works." };
  }
}

// Only expose assignment keys for threads present in the channel response.
export function forThreads(board: AssignmentResult, ids: string[]) {
  if ("error" in board) return board;
  const byThread = Object.fromEntries(ids.filter(id => board.byThread[id]).map(id => [id, board.byThread[id]]));
  return { ...board, byThread };
}

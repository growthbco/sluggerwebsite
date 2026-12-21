import { and, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { designRequests, inboxAssignments, smsMessages } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { assignmentStaff } from "@/lib/inbox-assignments";

export const runtime = "nodejs";

const fields = {
  assignee: z.union([z.literal("owner"), z.uuid()]).nullable(),
  due: z.iso.date().refine(date => date >= "0001-01-01").nullable(),
  revision: z.uuid().nullable(),
};
const requestSchema = z.discriminatedUnion("channel", [
  z.strictObject({ channel: z.literal("email"), thread: z.uuid().toLowerCase(), ...fields }),
  z.strictObject({ channel: z.literal("sms"), thread: z.string().regex(/^\+?[1-9]\d{6,14}$/), ...fields }),
]);

function failure(status: number, error: string) {
  return Response.json({ error }, { status });
}

export async function PUT(req: Request) {
  const gate = await requireApiRole("conversations");
  if (!gate.ok) return failure(gate.status, "Inbox access required.");
  if (!dbEnabled()) return failure(503, "Database unavailable.");
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400, "Invalid assignment or follow-up date.");
  const { thread, channel, assignee, due, revision } = parsed.data;
  const db = getDb();
  const t = inboxAssignments;
  try {
    const staff = await assignmentStaff(gate.session);
    if (!staff) return failure(403, "Sign in with a unique, active staff login.");
    const restricted = gate.session.role === "designer";
    if (restricted && assignee !== null && assignee !== staff.viewer) {
      return failure(403, "Designers can only assign themselves.");
    }
    if (assignee && !Object.hasOwn(staff.people, assignee)) {
      return failure(400, "Choose a current staff member.");
    }

    const [exists] = channel === "sms"
      ? await db.select({ id: smsMessages.id }).from(smsMessages).where(eq(smsMessages.phone, thread)).limit(1)
      : await db.select({ id: designRequests.id }).from(designRequests).where(eq(designRequests.id, thread)).limit(1);
    if (!exists) return failure(404, "Conversation not found.");

    // Compare-and-swap also protects two simultaneous claims on a new thread.
    const values = { assignee, due, updatedBy: staff.viewer, revision: crypto.randomUUID(), updatedAt: new Date() };
    const result = { assignee: t.assignee, due: t.due, revision: t.revision };
    const [saved] = revision
      ? await db.update(t).set(values).where(and(
          eq(t.channel, channel), eq(t.thread, thread), eq(t.revision, revision),
          restricted ? or(isNull(t.assignee), eq(t.assignee, staff.viewer)) : undefined,
        )).returning(result)
      : await db.insert(t).values({ channel, thread, ...values }).onConflictDoNothing().returning(result);
    if (!saved) return failure(409, "Assignment changed. Check the current owner and date before trying again.");
    return Response.json(saved);
  } catch {
    return failure(503, "Could not save this assignment. Try again shortly.");
  }
}

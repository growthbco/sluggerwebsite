import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { requireApiRole } from "@/lib/admin-auth";
import { markDesignUnresponsive } from "@/lib/design-requests";
import { findProofCloseoutCandidates } from "@/lib/follow-ups";

const input = z.strictObject({
  id: z.uuid(),
  proofAt: z.iso.datetime(),
  action: z.enum(["record_reply", "reviewed_archive"]),
});

export async function POST(request: Request) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return Response.json({ error: "Staff access required." }, { status: gate.status });
  if (!dbEnabled()) return Response.json({ error: "Database unavailable." }, { status: 503 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the review details." }, { status: 400 });
  const { id, proofAt, action } = parsed.data;
  const stale = () => Response.json({ error: "The request changed or is on hold. Refresh before continuing." }, { status: 409 });

  if (action === "record_reply") {
    const result = await getDb().execute(sql`
      insert into crm_activity(email, actor, action, detail)
      select lower(trim(contact_email)), 'Staff', 'Outside proof reply', jsonb_build_object('designRequestId',id)
      from design_requests where id=${id} and archived_at is null and status='proof_sent'
        and date_trunc('milliseconds',proof_sent_at)=${proofAt}::timestamptz
      returning id`);
    if (!result.rows.length) return stale();
  } else {
    const candidate = (await findProofCloseoutCandidates()).find(c => c.id === id);
    if (!candidate || candidate.proofSentAt.toISOString() !== proofAt) return stale();
    if (!(await markDesignUnresponsive(id, candidate)).ok) return stale();
  }
  revalidatePath("/admin/design-requests");
  revalidatePath("/admin/design-requests/" + id);
  return Response.json({ ok: true });
}

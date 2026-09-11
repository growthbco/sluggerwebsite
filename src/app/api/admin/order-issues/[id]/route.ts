import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { orderIssueReports } from "@/db/order-issues-schema";
import { requireApiRole } from "@/lib/admin-auth";
import { issueReviewSchema } from "@/lib/order-issue-validation";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return Response.json({ error: "Unauthorized" }, { status: gate.status });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "Not found" }, { status: 404 });
  const parsed = issueReviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a valid status and keep notes under 10,000 characters." }, { status: 400 });
  const updated = await getDb().update(orderIssueReports).set({ ...parsed.data, reviewedAt: new Date(), reviewedBy: gate.session.name })
    .where(eq(orderIssueReports.id, id)).returning({ id: orderIssueReports.id });
  return updated.length ? Response.json({ ok: true }) : Response.json({ error: "Not found" }, { status: 404 });
}

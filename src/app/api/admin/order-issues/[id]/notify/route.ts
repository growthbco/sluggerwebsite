import { z } from "zod";
import { requireApiRole } from "@/lib/admin-auth";
import { notifyOrderIssue } from "@/lib/order-issues";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireApiRole("customer");
  if (!gate.ok) return Response.json({ error: "Unauthorized" }, { status: gate.status });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "Not found" }, { status: 404 });
  const notified = await notifyOrderIssue(id);
  return Response.json(notified ? { ok: true } : { error: "Discord notification is still pending. The case remains saved." }, { status: notified ? 200 : 503 });
}

import { requireApiRole } from "@/lib/admin-auth";
import { callPermission } from "@/lib/call-permission";

export async function POST(req: Request) {
  const gate = await requireApiRole("voice");
  if (!gate.ok) return Response.json({ error: "Unauthorized" }, { status: gate.status });
  const body = await req.json().catch(() => null);
  const error = await callPermission(typeof body?.phone === "string" ? body.phone : "");
  return error ? Response.json({ error }, { status: 403 }) : Response.json({ ok: true });
}

import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { saveStaffBranding } from "@/lib/staff-branding";
import { getByDesignRequestId } from "@/lib/team-orders";
import { designRequests } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { postDesignThreadUpdate } from "@/lib/discord";

export const runtime = "nodejs";

// Capture the paid white-label decision at the design stage, before approval
// auto-creates a team order. If an unpaid order already exists, keep it in sync.
export async function POST(req: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });

  let body: { designRequestId?: string; whiteLabel?: boolean } = {};
  try {
    body = await req.json();
  } catch {}
  if (!body.designRequestId || typeof body.whiteLabel !== "boolean") {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const db = getDb();
  const [design] = await db.select().from(designRequests).where(eq(designRequests.id, body.designRequestId)).limit(1);
  if (!design) return NextResponse.json({ error: "Design request not found" }, { status: 404 });

  const order = await getByDesignRequestId(design.id);
  if (!await saveStaffBranding(design, order, body.whiteLabel)) {
    return NextResponse.json({error:"Review the linked order. Its price is confirmed or the order has changed."}, {status:409});
  }

  await postDesignThreadUpdate({
    threadId: design.discordThreadId ?? undefined,
    title: `${body.whiteLabel ? "⚠️ White-label confirmed" : "White-label removed"} - ${design.teamName} (${design.reference})`,
    description: body.whiteLabel
      ? "Customer accepted the $2.50-per-piece white-label upgrade ($50 minimum). Remove every Slugger mark from production: SA back logo, branded neck label, and branded lower-front size/barcode tag. The final charge will be calculated from the submitted roster."
      : "White-label is no longer enabled. Use the standard Slugger branding unless a newer customer instruction says otherwise.",
    username: "Slugger Design Requests",
  });

  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { dbEnabled } from "@/db";
import { stripeEnabled } from "@/lib/stripe";
import { requireApiRole } from "@/lib/admin-auth";
import { previewTeamOrderInvoice, sendTeamOrderInvoice } from "@/lib/team-order-invoicing";

export const runtime = "nodejs";

// Admin "Send invoice" button - the actual invoicing logic lives in
// src/lib/team-order-invoicing.ts (shared with roster-submit auto-invoicing).
export async function POST(req: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return NextResponse.json({ error: gate.status === 403 ? "Forbidden" : "Unauthorized" }, { status: gate.status });

  let body: { prepareOnly?: boolean; preview?: boolean; revision?: string; reason?: string; teamOrderId?: string; stage?: string; ship?: "auto" | "pickup"; shipWeightOz?: number } = {};
  try {
    body = await req.json();
  } catch {}
  if (!body.teamOrderId) return NextResponse.json({ error: "Missing teamOrderId" }, { status: 400 });

  if (!dbEnabled() || (body.preview !== true && !stripeEnabled())) {
    return NextResponse.json({ error: "Database or Stripe not configured" }, { status: 503 });
  }
  const options = {
    teamOrderId: body.teamOrderId,
    stage: body.stage === "balance" ? "balance" as const : "deposit" as const,
    ship: body.ship,
    shipWeightOz: body.shipWeightOz,
    prepareOnly: body.prepareOnly === true,
  };
  if (body.preview === true) {
    const preview = await previewTeamOrderInvoice(options);
    return NextResponse.json(preview, { status: preview.ok ? 200 : preview.status, headers: { "Cache-Control": "private, no-store" } });
  }
  if (!body.revision) return NextResponse.json({ error: "Review pricing before sending." }, { status: 409 });
  const result = await sendTeamOrderInvoice(options, {
    actor: gate.session.name, revision: body.revision, reason: typeof body.reason === "string" ? body.reason : "",
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const { ok, teamName, reference, ...rest } = result;
  void teamName; void reference;
  return NextResponse.json({ ok, ...rest });
}

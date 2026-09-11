import { NextResponse } from "next/server";
import { dbEnabled } from "@/db";
import { customerRosterLockMessage, getByManageToken, setJerseyMaterial, setRequiresNames, setNamePlacement, NamePlacementChangeError } from "@/lib/team-orders";
import { resolveJerseyMaterial } from "@/lib/order-items";
import { isNamePlacement } from "@/lib/name-placement";

export const runtime = "nodejs";

// Coach roster settings, saved from their manage link and locked at payment.
export async function PATCH(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const order = await getByManageToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const lockMessage = customerRosterLockMessage(order);
  if (lockMessage) return NextResponse.json({ error: lockMessage, code: "ROSTER_LOCKED" }, { status: 409 });

  let body: { namePlacement?: unknown; requiresNames?: boolean; jerseyMaterial?: string } = {};
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid settings");
    body = parsed;
  } catch { return NextResponse.json({ error: "Choose a valid setting." }, { status: 400 }); }
  if (Object.hasOwn(body, "namePlacement")) {
    if (!isNamePlacement(body.namePlacement)) {
      return NextResponse.json({ error: "Choose No names, Front, or Back." }, { status: 400 });
    }
    if (typeof body.requiresNames === "boolean" && body.requiresNames !== (body.namePlacement !== "none")) {
      return NextResponse.json({ error: "Name placement and names setting must agree." }, { status: 400 });
    }
    try {
      const saved = await setNamePlacement(order.id, body.namePlacement);
      return NextResponse.json({ ok: true, ...saved });
    } catch (error) {
      if (error instanceof NamePlacementChangeError) {
        return NextResponse.json({ error: error.message, code: "ROSTER_LOCKED" }, { status: 409 });
      }
      console.error("Name placement save failed:", error);
      return NextResponse.json({ error: "Could not save name placement. Please try again." }, { status: 500 });
    }
  }
  if (typeof body.requiresNames === "boolean") {
    try { await setRequiresNames(order.id, body.requiresNames); }
    catch (error) {
      if (error instanceof NamePlacementChangeError) return NextResponse.json({ error: error.message, code: "ROSTER_LOCKED" }, { status: 409 });
      throw error;
    }
    return NextResponse.json({ ok: true });
  }
  const selectedMaterial = body.jerseyMaterial
    ? resolveJerseyMaterial(body.jerseyMaterial, order.jerseyStyle, order.sport)
    : undefined;
  if (selectedMaterial) {
    await setJerseyMaterial(order.id, selectedMaterial);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Choose a valid setting." }, { status: 400 });
}

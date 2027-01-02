import { NextResponse } from "next/server";
import { dbEnabled } from "@/db";
import { customerRosterLockMessage, getByManageToken, updateRosterRow, deleteRosterRow, getLinkedDesignPreview } from "@/lib/team-orders";
import { rosterRowIssue } from "@/lib/roster-validation";

export const runtime = "nodejs";

// The coach can correct/remove a roster row from their manage link, even after
// submission - but only until payment funds production. Pre-deposit edits stay
// quiet in Discord; the payment event posts one final locked roster snapshot.

export async function PATCH(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const order = await getByManageToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const lockMessage = customerRosterLockMessage(order);
  if (lockMessage) return NextResponse.json({ error: lockMessage, code: "ROSTER_LOCKED" }, { status: 409 });

  let body: { rowId?: string; playerName?: string; playerNumber?: string; sizes?: Record<string, string>; notes?: string; design?: string } = {};
  try { body = await req.json(); } catch {}
  if (!body.rowId) return NextResponse.json({ error: "Missing row" }, { status: 400 });
  if (body.sizes !== undefined || body.design !== undefined) {
    const designs = (await getLinkedDesignPreview(order.designRequestId))?.designs ?? [];
    if (body.sizes !== undefined) {
      const issue = rosterRowIssue({ sizes: body.sizes, design: body.design }, order.items ?? ["jersey"], order.sport, designs, order.jerseyStyle);
      if (issue) return NextResponse.json({ error: issue }, { status: 400 });
    }
    if (body.design !== undefined && !designs.some(d => d.label === body.design)) {
      return NextResponse.json({ error: "Choose an approved design." }, { status: 400 });
    }
  }

  const patch = {
    ...(body.playerName !== undefined ? { playerName: String(body.playerName).trim().slice(0, 60) } : {}),
    ...(body.playerNumber !== undefined ? { playerNumber: String(body.playerNumber).trim().slice(0, 4) } : {}),
    ...(body.notes !== undefined ? { notes: String(body.notes).trim().slice(0, 200) } : {}),
    ...(body.design !== undefined ? { design: String(body.design).trim().slice(0, 60) } : {}),
    ...(body.sizes
      ? {
          sizes: Object.fromEntries(
            Object.entries(body.sizes)
              .filter(([, value]) => value),
          ),
        }
      : {}),
  };

  const ok = await updateRosterRow(order.id, body.rowId, patch, { replaceSizes: true });
  if (!ok) return NextResponse.json({ error: "Player not found on this order" }, { status: 404 });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const order = await getByManageToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const lockMessage = customerRosterLockMessage(order);
  if (lockMessage) return NextResponse.json({ error: lockMessage, code: "ROSTER_LOCKED" }, { status: 409 });

  let body: { rowId?: string } = {};
  try { body = await req.json(); } catch {}
  if (!body.rowId) return NextResponse.json({ error: "Missing row" }, { status: 400 });

  const ok = await deleteRosterRow(order.id, body.rowId);
  if (!ok) return NextResponse.json({ error: "Player not found on this order" }, { status: 404 });

  return NextResponse.json({ ok: true });
}

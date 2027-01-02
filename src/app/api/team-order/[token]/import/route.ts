import { NextResponse } from "next/server";
import { dbEnabled } from "@/db";
import { customerRosterLockMessage, getByManageToken, getLinkedDesignPreview, importCoachRoster, type RosterInput } from "@/lib/team-orders";
import { rosterRowIssue } from "@/lib/roster-validation";
import { approvedDesignsNeedPlayerChoice } from "@/lib/order-items";

export const runtime = "nodejs";

type IncomingRow = {
  name?: string;
  number?: string;
  sizes?: Record<string, string>;
  notes?: string;
  design?: string;
};

// Coach bulk-adds reviewed roster rows (authed by the private manage token).
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const { token } = await params;
  const order = await getByManageToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const lockMessage = customerRosterLockMessage(order);
  if (lockMessage) return NextResponse.json({ error: lockMessage, code: "ROSTER_LOCKED" }, { status: 409 });
  if (order.status !== "draft" && order.status !== "collecting") {
    return NextResponse.json({ error: "This order is already submitted - email us to change the roster." }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const rows: IncomingRow[] = body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) {
    return NextResponse.json({ error: "Add 1 to 200 rows at a time." }, { status: 400 });
  }
  const items = order.items ?? ["jersey"];
  const designs = (await getLinkedDesignPreview(order.designRequestId))?.designs ?? [];
  const needsDesign = approvedDesignsNeedPlayerChoice(designs, items);
  const batch: RosterInput[] = [];
  for (const [index, row] of rows.entries()) {
    const invalid = (message: string) => NextResponse.json({ error: `Row ${index + 1} — ${message}` }, { status: 400 });
    if (!row?.sizes) return invalid("Choose a size.");
    const issue = rosterRowIssue({ sizes:row.sizes, design:row.design }, items, order.sport, designs, order.jerseyStyle);
    if (issue) return invalid(issue);
    const sizes = Object.fromEntries(Object.entries(row.sizes).filter(([, value]) => value));
    const playerName = String(row.name ?? "").trim();
    const playerNumber = String(row.number ?? "").trim();
    const notes = String(row.notes ?? "").trim();
    if (playerName.length > 60 || playerNumber.length > 4 || notes.length > 200) {
      return invalid("Use up to 60 characters for a name, 4 for a number and 200 for notes.");
    }
    batch.push({ playerName, playerNumber, sizes, notes: notes || undefined,
      design: needsDesign ? row.design : designs.length === 1 ? designs[0].label : undefined });
  }
  const added = await importCoachRoster(order.id, batch);
  if (!added) return NextResponse.json({ error: "Your order is locked. Refresh to see the current status." }, { status: 409 });
  return NextResponse.json({ ok: true, added });
}

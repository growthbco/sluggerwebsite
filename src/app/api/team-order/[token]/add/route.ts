import { NextResponse } from "next/server";
import { dbEnabled } from "@/db";
import { customerRosterLockMessage, getBySelfEntryToken, getLinkedDesignPreview, importCoachRoster } from "@/lib/team-orders";
import { rosterRowIssue } from "@/lib/roster-validation";
import { approvedDesignsNeedPlayerChoice } from "@/lib/order-items";

export const runtime = "nodejs";

// A player adds their own row via the public self-entry link.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!dbEnabled()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  const { token } = await params;

  const order = await getBySelfEntryToken(token);
  if (!order) return NextResponse.json({ error: "Link not found" }, { status: 404 });
  const lockMessage = customerRosterLockMessage(order);
  if (lockMessage) return NextResponse.json({ error: lockMessage, code: "ROSTER_LOCKED" }, { status: 409 });
  if (!order.selfEntryOpen) {
    return NextResponse.json({ error: "This roster is closed - it's already been submitted." }, { status: 409 });
  }

  let body: { playerName?: string; playerNumber?: string; sizes?: Record<string, string>; notes?: string; designs?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const items = order.items ?? ["jersey"];
  const options = (await getLinkedDesignPreview(order.designRequestId))?.designs ?? [];
  const selections = Array.isArray(body?.designs) ? [...new Set(body.designs)] : [];
  if (selections.some(value => !options.some(o => o.label === value))) {
    return NextResponse.json({ error: "Designs changed. Refresh and choose an approved design." }, { status: 409 });
  }
  const choice = approvedDesignsNeedPlayerChoice(options, items);
  const issue = rosterRowIssue({ sizes: body?.sizes, design: selections[0] }, items, order.sport, options, order.jerseyStyle);
  if (issue) return NextResponse.json({ error: issue }, { status: 400 });

  // One atomic write, so a closed roster never gets just part of a player's kit.
  const picks = choice ? selections : [options.length === 1 ? options[0].label : undefined];
  const sizes = Object.fromEntries(Object.entries(body.sizes ?? {}).filter(([, value]) => value));
  try {
    const added = await importCoachRoster(order.id, picks.map(design => ({
      playerName: body.playerName, playerNumber: body.playerNumber, sizes, notes: body.notes, design,
    })), "self");
    if (!added) return NextResponse.json({ error: "This roster has closed." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("Self entry failed:", e);
    return NextResponse.json({ error: "Could not save your entry" }, { status: 500 });
  }
}

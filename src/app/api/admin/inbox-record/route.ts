import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { designRequests as d, smsMessages, teamOrders as o, teamOrderRoster as r } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { approvedDesignOptions } from "@/lib/approved-design-options";
import { approvedMockupImages, customerProofs, formatProducts } from "@/lib/design-requests";
import { countRosterPieces, sizeBreakdown } from "@/lib/order-items";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const input = z.discriminatedUnion("channel", [
  z.strictObject({ channel: z.literal("email"), threadId: z.uuid(), project: z.uuid().optional() }),
  z.strictObject({ channel: z.literal("sms"), threadId: z.string().regex(/^\+?[1-9]\d{6,14}$/), project: z.uuid().optional() }),
]);
function fail(status: number) {
  return Response.json({ error: "Conversation details unavailable" }, { status, headers });
}

export async function GET(request: Request) {
  const gate = await requireApiRole("money");
  if (!gate.ok) return fail(gate.status);
  if (!dbEnabled()) return fail(503);
  const params = new URL(request.url).searchParams;
  const result = input.safeParse(Object.fromEntries(params));
  if (!result.success || Object.keys(result.data).length !== params.size) return fail(400);
  const { channel, threadId, project } = result.data;
  try {
    const db = getDb();
    // A saved conversation is required. Normalize US phone formatting without
    // matching an unrelated international contact on just a suffix.
    if (channel === "sms") {
      const [thread] = await db.select({ phone: smsMessages.phone }).from(smsMessages)
        .where(eq(smsMessages.phone, threadId)).limit(1);
      if (!thread) return fail(404);
    }
    const digits = threadId.replace(/^\+/, "");
    const phones = /^1?\d{10}$/.test(digits) ? [digits.slice(-10), "1" + digits.slice(-10)] : [digits];
    const matches = (field: typeof d.contactPhone | typeof o.contactPhone) =>
      inArray(sql`regexp_replace(${field}, '[^0-9]', '', 'g')`, phones);
    const designs = await db.select({ id: d.id, team: d.teamName, ref: d.reference })
      .from(d).where(channel === "email"
        ? and(eq(d.id, threadId), sql`jsonb_array_length(${d.messages}) > 0`)
        : and(matches(d.contactPhone), isNull(d.archivedAt))).orderBy(desc(d.updatedAt));
    if (channel === "email" && !designs.length) return fail(404);
    const related = inArray(o.designRequestId, designs.map(item => item.id));
    const orders = await db.select({ id: o.id, team: o.teamName, ref: o.reference, designId: o.designRequestId })
      .from(o).where(and(isNull(o.archivedAt), channel === "email" ? related : or(matches(o.contactPhone), related)))
      .orderBy(desc(o.updatedAt));
    const linked = new Set(orders.map(row => row.designId));
    const projects = [
      ...orders.map(({ id, team, ref }) => ({ id, team, ref })),
      ...designs.filter(item => !linked.has(item.id)),
    ];
    // A phone can belong to more than one team. Wait for an explicit choice
    // before showing the artwork, sizes, money, or Discord for any of them.
    if (!project && projects.length !== 1) return Response.json({ projects, record: null }, { headers });
    const selected = project ? projects.find(p => p.id === project) : projects[0];
    if (!selected) return fail(404);
    const match = orders.find(p => p.id === selected.id);
    const designId = match ? match.designId : selected.id;
    const [[order], [design], roster] = await Promise.all([
      match ? db.select().from(o).where(and(eq(o.id, match.id), isNull(o.archivedAt))).limit(1) : [],
      designId ? db.select().from(d).where(eq(d.id, designId)).limit(1) : [],
      match ? db.select({ design: r.design, size: r.size, sizes: r.sizes, quantity: r.quantity })
        .from(r).where(eq(r.teamOrderId, match.id)).orderBy(r.position) : [],
    ]);
    if ((match && (!order || order.designRequestId !== designId)) || (!order && !design)) return fail(404);
    const source = order ?? design!;
    const approved = design ? approvedMockupImages(design) : [];
    const artwork = order?.approvedDesignUrl;
    if (artwork && !design?.supersededProofUrls?.includes(artwork) && !approved.includes(artwork)) approved.push(artwork);
    const current = design ? customerProofs(design).current : [];
    const proofs = approvedDesignOptions([...approved, ...current], design?.proofLabels)
      .filter(({ image }) => /^https:\/\/|^\/(?![\/\\])/.test(image))
      .map(({ image, label }) => ({ url: image, label: label + (approved.includes(image) ? " · Approved" : " · For review") }));
    const items = order?.items?.length ? order.items : ["jersey"];
    const grouped = new Map<string, Array<(typeof roster)[number]>>();
    for (const row of roster) {
      const name = row.design?.trim() || (approved.length > 1 ? "Unassigned" : order?.jerseyStyle || "Team order");
      if (!grouped.has(name)) grouped.set(name, []);
      grouped.get(name)!.push(row);
    }
    const groups = Array.from(grouped, ([name, rows]) => ({
      name, count: countRosterPieces(rows, items), sizes: sizeBreakdown(rows, items, order?.sport),
    }));
    const events: { title: string; time: string }[] = [];
    function log(title: string, at?: Date | null) {
      if (at) events.push({ title, time: at.toISOString() });
    }
    log("Design requested", design?.createdAt);
    log("Proof shared", design?.proofSentAt);
    log("Artwork approved", design?.approvedAt);
    log("Order created", order?.createdAt);
    log("Roster submitted", order?.submittedAt);
    if (order?.depositPaidAt && (!order.invoicePaidAt || order.depositPaidAt < order.invoicePaidAt)) log("Deposit received", order.depositPaidAt);
    log("Paid in full", order?.invoicePaidAt);
    log("Print file checked", order?.printFileVerifiedAt);
    log("Shipped", order?.shippedAt);
    log("Delivered", order?.deliveredAt);
    events.sort((a, b) => b.time.localeCompare(a.time));
    // Return an allowlist, never the full records or checkout and manage URLs.
    const record = {
      team: source.teamName, sport: source.sport, ref: source.reference, status: source.status,
      orderId: order?.id, designId: design?.id, hasDiscord: Boolean(order?.discordThreadId || design?.discordThreadId),
      promised: order?.promisedInHandAt, requested: order?.requestedInHandAt ?? design?.neededBy,
      quote: order?.quotedTotalCents, deposit: order?.depositCents,
      paid: Boolean(order?.invoicePaidAt), deposited: Boolean(order?.depositPaidAt),
      product: design && formatProducts(design.productTypes, design.jerseyStyle),
      estimated: design?.estimatedPieces, proofs, groups, events,
    };
    return Response.json({ projects, record }, { headers });
  } catch {
    return fail(503);
  }
}

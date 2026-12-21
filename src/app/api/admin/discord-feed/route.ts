import { eq } from "drizzle-orm";
import { z } from "zod";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrders } from "@/db/schema";
import { requireApiRole } from "@/lib/admin-auth";
import { DiscordFeedError, discordId, readDiscordFeed } from "@/lib/discord-feed";

export const runtime = "nodejs";
const projectId = z.string().regex(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
const input = z.union([
  z.strictObject({ teamOrderId: projectId, before: discordId.optional() }),
  z.strictObject({ designRequestId: projectId, before: discordId.optional() }),
]);
const headers = { "Cache-Control": "private, no-store" };
function failure(status: number, code: string, error: string, retryAfter?: number) {
  return Response.json({ error, code, retryAfter }, {
    status, headers: retryAfter ? { ...headers, "Retry-After": String(retryAfter) } : headers,
  });
}

export async function GET(request: Request) {
  const auth = await requireApiRole("money");
  if (!auth.ok) return failure(auth.status, auth.status === 401 ? "unauthorized" : "forbidden", "Staff access required.");
  const params = new URL(request.url).searchParams;
  const parsed = input.safeParse(Object.fromEntries(params));
  if (!parsed.success || params.size !== Object.keys(parsed.data).length)
    return failure(400, "invalid_input", "Choose one valid order or design and an optional message cursor.");
  if (!dbEnabled()) return failure(503, "unconfigured", "The order database is unavailable.");

  try {
    // Resolve exclusively through persisted project links. A client can never
    // use the CRM bot to enumerate an arbitrary Discord channel or user.
    const db = getDb();
    const query = parsed.data;
    let threadId: string | null = null;
    let designId: string | null = null;
    if ("teamOrderId" in query) {
      const [order] = await db.select({
        discordThreadId: teamOrders.discordThreadId, designRequestId: teamOrders.designRequestId,
      }).from(teamOrders).where(eq(teamOrders.id, query.teamOrderId)).limit(1);
      if (!order) return failure(404, "not_found", "Order not found.");
      threadId = order.discordThreadId;
      designId = order.designRequestId;
    } else {
      designId = query.designRequestId;
    }
    if (threadId == null && designId) {
      const [design] = await db.select({ discordThreadId: designRequests.discordThreadId })
        .from(designRequests).where(eq(designRequests.id, designId)).limit(1);
      if (!design && "designRequestId" in query) return failure(404, "not_found", "Design request not found.");
      threadId = design?.discordThreadId ?? null;
    }
    if (!threadId || !discordId.safeParse(threadId).success)
      return failure(404, "unlinked", "No valid Discord thread is linked to this project.");
    return Response.json(await readDiscordFeed(threadId, query.before, request.signal), { headers });
  } catch (e) {
    if (e instanceof DiscordFeedError) return failure(e.status, e.code, e.message, e.retryAfter);
    return failure(503, "unavailable", "Could not load the linked conversation.");
  }
}

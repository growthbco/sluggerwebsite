import { waitUntil } from "@vercel/functions";
import { eq, inArray, or } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrders } from "@/db/schema";
import { archiveDiscordThread, discordBotEnabled } from "@/lib/discord-bot";
import { refreshDiscordThreadSummaries } from "@/lib/discord-project-summary";

type ArchiveOrder = { id: string; status: string; designRequestId: string | null; discordThreadId: string | null };
type ArchiveDesign = { id: string; status: string; discordThreadId: string | null };
export type DiscordArchiveContext = {
  threadId: string | null;
  orders: ArchiveOrder[];
  designs: ArchiveDesign[];
  missingLinkedDesign: boolean;
};

const orderFields = { id: teamOrders.id, status: teamOrders.status, designRequestId: teamOrders.designRequestId, discordThreadId: teamOrders.discordThreadId };
const designFields = { id: designRequests.id, status: designRequests.status, discordThreadId: designRequests.discordThreadId };

/** Resolve saved links only. Completing an order must never create a thread.
 * Select identifiers/statuses only; this cleanup needs no customer details,
 * manage tokens, shipping destinations, or production/customer links. */
export async function loadDiscordArchiveContext(orderId: string): Promise<DiscordArchiveContext | null> {
  const db = getDb();
  const [order] = await db.select(orderFields).from(teamOrders).where(eq(teamOrders.id, orderId)).limit(1);
  if (!order) return null;
  const [linkedDesign] = order.designRequestId
    ? await db.select(designFields).from(designRequests).where(eq(designRequests.id, order.designRequestId)).limit(1) : [];
  const threadId = order.discordThreadId || linkedDesign?.discordThreadId || null;
  if (!threadId) return { threadId, orders: [order], designs: linkedDesign ? [linkedDesign] : [], missingLinkedDesign: Boolean(order.designRequestId && !linkedDesign) };

  const [threadOrders, threadDesigns] = await Promise.all([
    db.select(orderFields).from(teamOrders).where(eq(teamOrders.discordThreadId, threadId)),
    db.select(designFields).from(designRequests).where(eq(designRequests.discordThreadId, threadId)),
  ]);
  // A legacy sibling may have no saved thread or a different saved thread.
  // Its shared design still makes it part of the project for archive safety.
  const designIds = [...new Set([
    ...threadDesigns.map((design) => design.id),
    ...[order, ...threadOrders].flatMap((entry) => entry.designRequestId ? [entry.designRequestId] : []),
  ])];
  const [orders, designs] = await Promise.all([
    db.select(orderFields).from(teamOrders).where(or(
      eq(teamOrders.discordThreadId, threadId),
      ...(designIds.length ? [inArray(teamOrders.designRequestId, designIds)] : []),
    )),
    designIds.length ? db.select(designFields).from(designRequests).where(inArray(designRequests.id, designIds)) : Promise.resolve([]),
  ]);
  return { threadId, orders, designs, missingLinkedDesign: designIds.some((id) => !designs.some((design) => design.id === id)) };
}

/** Unknown or merely approved/archived work is not completion. Only explicit
 * terminal order/design states allow this automatic cleanup. */
export function discordArchiveBlockReason(context: DiscordArchiveContext | null, orderId: string): string | null {
  if (!context || !context.orders.some((order) => order.id === orderId)) return "missing_order";
  if (!context.threadId) return "missing_thread";
  if (context.missingLinkedDesign) return "missing_linked_design";
  if (context.orders.some((order) => !["shipped", "cancelled"].includes(order.status))) return "active_order";
  if (context.designs.some((design) => !["ordered", "cancelled"].includes(design.status))) return "active_design";
  return null;
}

type ArchiveDependencies = {
  enabled: () => boolean;
  load: (orderId: string) => Promise<DiscordArchiveContext | null>;
  refresh: (threadId: string) => Promise<{ ok: boolean; reason?: string }>;
  archive: (threadId: string) => Promise<boolean>;
};
const dependencies: ArchiveDependencies = {
  enabled: () => dbEnabled() && discordBotEnabled(),
  load: loadDiscordArchiveContext,
  refresh: refreshDiscordThreadSummaries,
  archive: archiveDiscordThread,
};

export type DiscordArchiveResult = { archived: boolean; reason?: string };

/** Best effort Discord maintenance only. The order's shipped/pickup state and
 * customer notifications are already committed and are never changed here. */
export async function archiveCompletedTeamOrderDiscordThread(orderId: string, deps: ArchiveDependencies = dependencies): Promise<DiscordArchiveResult> {
  if (!orderId || !deps.enabled()) return { archived: false, reason: "integration_unavailable" };
  try {
    const before = await deps.load(orderId);
    if (!before?.threadId) return { archived: false, reason: before ? "missing_thread" : "missing_order" };
    const refreshed = await deps.refresh(before.threadId);
    if (!refreshed.ok) return { archived: false, reason: refreshed.reason ?? "summary_refresh_failed" };
    // Summary work includes network calls. Re-read immediately before archive
    // so a sibling added/reopened or a link changed during that work blocks it.
    const current = await deps.load(orderId);
    if (current?.threadId !== before.threadId) return { archived: false, reason: "thread_changed" };
    const blocked = discordArchiveBlockReason(current, orderId);
    if (blocked) return { archived: false, reason: blocked };
    const archived = await deps.archive(before.threadId);
    return archived ? { archived: true } : { archived: false, reason: "archive_failed" };
  } catch {
    return { archived: false, reason: "archive_check_failed" };
  }
}

export function scheduleCompletedTeamOrderDiscordArchive(orderId: string): void {
  if (!orderId || !dependencies.enabled()) return;
  waitUntil(archiveCompletedTeamOrderDiscordThread(orderId));
}

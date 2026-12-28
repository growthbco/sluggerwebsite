import { automaticPriority, type DesignerPriority } from "@/lib/designer-schedule";
import { loadScheduleContexts, type ScheduleContext } from "@/lib/designer-schedule-store";
import { syncDesignerNotices } from "@/lib/discord-designer-notices";
import { randomUUID } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrderRoster, teamOrders } from "@/db/schema";
import { discordProjectSummaries as summaries } from "@/db/discord-summary-schema";
import { discordBotEnabled, setThreadStageTag, upsertDiscordCurrentSummary, type StageTag } from "@/lib/discord-bot";
import { buildDiscordProjectSummary, getDiscordProjectSummaryStage, isActiveDesignerProject, type DiscordProjectSummaryInput } from "@/lib/discord-project-summary-format";

const LEASE_KEY = "thread:lease";
const LEASE_MS = 300_000;
const REFRESH_BUDGET_MS = 90_000;
const keyWhere = (threadId: string, projectKey: string) => and(eq(summaries.threadId, threadId), eq(summaries.projectKey, projectKey));

export type DiscordSummaryRefreshResult = {
  ok: boolean;
  reason?: string;
  summaries: Array<{ projectKey: string; messageId: string | null; pinned: boolean; reason?: string }>;
};

/** Read-only order/design lookup. No token links, customer contact, costs, or
 * guessed billing addresses are transmitted by this integration. */
async function loadThreadProjects(threadId: string) {
  const db = getDb();
  const threadDesigns = await db.select().from(designRequests).where(eq(designRequests.discordThreadId, threadId));
  const designIds = threadDesigns.map((design) => design.id);
  const orders = await db.select().from(teamOrders).where(or(
    eq(teamOrders.discordThreadId, threadId),
    ...(designIds.length ? [and(isNull(teamOrders.discordThreadId), inArray(teamOrders.designRequestId, designIds))] : []),
  ));
  const missingDesignIds = [...new Set(orders.flatMap((order) => order.designRequestId && !designIds.includes(order.designRequestId) ? [order.designRequestId] : []))];
  const linkedDesigns = missingDesignIds.length
    ? await db.select().from(designRequests).where(inArray(designRequests.id, missingDesignIds)) : [];
  const designById = new Map([...threadDesigns, ...linkedDesigns].map((design) => [design.id, design]));
  const roster = orders.length
    ? await db.select().from(teamOrderRoster).where(inArray(teamOrderRoster.teamOrderId, orders.map((order) => order.id))).orderBy(asc(teamOrderRoster.position)) : [];
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com").replace(/\/$/, "");
  const projects: Array<{ key: string; designId: string | null; sourceUpdatedAt: Date | null; context?: ScheduleContext; input: DiscordProjectSummaryInput }> = [];
  for (const design of threadDesigns) {
    projects.push({ key: `design:${design.id}`, designId: design.id, sourceUpdatedAt: design.updatedAt,
      input: { design, adminDesignUrl: `${site}/admin/design-requests/${design.id}` } });
  }
  for (const order of orders) {
    const design = order.designRequestId ? designById.get(order.designRequestId) : null;
    const sourceDates = [order.updatedAt, design?.updatedAt].filter((value): value is Date => Boolean(value));
    projects.push({ key: `order:${order.id}`, designId: order.designRequestId, sourceUpdatedAt: sourceDates.length ? new Date(Math.max(...sourceDates.map((value) => value.getTime()))) : null, input: {
      order,
      design,
      roster: roster.filter((row) => row.teamOrderId === order.id),
      adminOrderUrl: `${site}/admin/team-order/${order.id}`,
      ...(order.designRequestId ? { adminDesignUrl: `${site}/admin/design-requests/${order.designRequestId}` } : {}),
    } });
  }
  const contexts = await loadScheduleContexts({ designRequestIds: designIds, teamOrderIds: orders.map(order => order.id) });
  for (const project of projects) {
    const context = contexts.get(project.key.split(":")[1]);
    if (!context) continue;
    project.context = context;
    project.input.schedule = context.schedule;
    if (context.updatedAt && (!project.sourceUpdatedAt || context.updatedAt > project.sourceUpdatedAt)) project.sourceUpdatedAt = context.updatedAt;
  }
  return projects;
}

/** Refresh the existing thread. Staff can also request a quiet pin repair. It cannot create an unrelated forum
 * thread, release an order, alter a payment, or unlock customer roster edits.
 * Persisting IDs and a per-thread DB lease prevents duplicate pinned cards.
 * Ambiguous creates are held for reconciliation instead of blindly repeated. */
export async function refreshDiscordThreadSummaries(threadId?: string | null, options: { quiet?: boolean } = {}): Promise<DiscordSummaryRefreshResult> {
  const result: DiscordSummaryRefreshResult = { ok: false, summaries: [] };
  if (!threadId || !/^\d{15,20}$/.test(threadId)) return { ...result, reason: "missing_thread" };
  if (!dbEnabled()) return { ...result, reason: "database_unavailable" };
  if (!discordBotEnabled()) return { ...result, reason: "bot_unavailable" };
  const owner = randomUUID();
  const db = getDb();
  const deadline = Date.now() + REFRESH_BUDGET_MS;
  let leaseOwned = false;
  const renewLease = async () => {
    const [renewed] = await db.update(summaries).set({ lockedUntil: new Date(Date.now() + LEASE_MS) })
      .where(and(keyWhere(threadId, LEASE_KEY), eq(summaries.lockOwner, owner), gt(summaries.lockedUntil, new Date()))).returning();
    return Boolean(renewed);
  };
  try {
    // Bump even if another request owns the lease. Its conditional release
    // sees the newer revision and re-reads the latest DB data before finishing.
    await db.insert(summaries).values({ threadId, projectKey: LEASE_KEY, revision: 1 })
      .onConflictDoUpdate({ target: [summaries.threadId, summaries.projectKey], set: { revision: sql`${summaries.revision} + 1`, updatedAt: new Date() } });
    const [lease] = await db.update(summaries).set({ lockOwner: owner, lockedUntil: new Date(Date.now() + LEASE_MS) })
      .where(and(keyWhere(threadId, LEASE_KEY), or(isNull(summaries.lockOwner), isNull(summaries.lockedUntil), lt(summaries.lockedUntil, new Date())))).returning();
    if (!lease) return { ...result, reason: "refresh_in_progress" };
    leaseOwned = true;
    let revision = lease.revision;
    for (let pass = 0; pass < 3; pass++) {
      delete result.reason;
      result.summaries = [];
      const projects = await loadThreadProjects(threadId);
      if (!projects.length) return { ...result, reason: "no_linked_project" };
      // Bound a request's work. No project is silently declared synchronized.
      if (projects.length > 20) return { ...result, reason: "too_many_linked_projects" };
      for (const project of projects) {
        if (Date.now() >= deadline) return { ...result, ok: false, reason: "refresh_budget_exhausted" };
        if (!await renewLease()) return { ...result, ok: false, reason: "refresh_lease_lost" };
        await db.insert(summaries).values({ threadId, projectKey: project.key }).onConflictDoNothing();
        const [previous] = await db.select().from(summaries).where(keyWhere(threadId, project.key));
        if (previous.createPending) {
          result.summaries.push({ projectKey: project.key, messageId: previous.messageId, pinned: previous.pinned, reason: "creation_needs_reconciliation" });
          continue;
        }
        const saved = await upsertDiscordCurrentSummary({
          threadId, messageId: previous.messageId, projectKey: project.key,
          body: buildDiscordProjectSummary(project.input),
          deadline,
          beforeCreate: async () => {
            if (!await renewLease()) throw new Error("Discord summary lease lost before creation");
            // Record intent immediately before POST, including a replacement
            // after 404. Ordinary existing-ID edits cannot leave a false
            // creation hold if a process exits before saving its result.
            await db.update(summaries).set({ createPending: true, updatedAt: new Date() }).where(keyWhere(threadId, project.key));
          },
        });
        await db.update(summaries).set({
          messageId: saved.messageId ?? previous.messageId,
          pinned: saved.pinned,
          // An uncertain replacement returns the OLD (deleted) ID. Its mere
          // presence does not prove the new message was saved successfully.
          createPending: Boolean(saved.uncertain),
          ...(saved.ok && saved.pinned && !saved.reason ? { syncedAt: new Date() } : {}),
          ...(saved.ok ? { sourceUpdatedAt: project.sourceUpdatedAt } : {}),
          lastError: saved.reason ?? (saved.ok ? null : "summary_update_failed"),
          updatedAt: new Date(),
        }).where(keyWhere(threadId, project.key));
        result.summaries.push({ projectKey: project.key, messageId: saved.messageId, pinned: saved.pinned,
          ...(!saved.ok || saved.reason ? { reason: saved.reason ?? "summary_update_failed" } : {}) });
      }
      // One forum stage for the entire project, never whichever sibling order
      // happened to send the most recent payment. An unresolved design wins.
      if (Date.now() >= deadline) return { ...result, ok: false, reason: "refresh_budget_exhausted" };
      if (!await renewLease()) return { ...result, ok: false, reason: "refresh_lease_lost" };
      const orderDesignIds = new Set(projects.filter((project) => project.input.order && project.designId).map((project) => project.designId));
      // A design explicitly handed off to its linked orders is represented by
      // those orders' stages. Keep its pinned card, but do not let its historical
      // artwork state outrank Shipped. Unfinished/unrelated designs still count.
      const stageProjects = projects.filter((project) => !(!project.input.order
        && project.input.design?.status === "ordered" && orderDesignIds.has(project.designId)));
      const stages = new Set<StageTag>(stageProjects.map((project) => getDiscordProjectSummaryStage(project.input)));
      const precedence: StageTag[] = ["🛠️ Needs Changes", "👀 Awaiting Review", "🎨 Designing", "💳 Awaiting Payment", "📋 Roster In", "💰 Deposit Paid", "💸 Paid in Full", "🏭 In Production", "✅ Approved", "🚚 Shipped", "🚫 Cancelled", "💤 Unresponsive"];
      const stage = precedence.find((value) => stages.has(value));
      const active = stageProjects.filter(({ input }) => isActiveDesignerProject(input));
      const priorities = (active.length ? active : stageProjects).map(({ input }) => input.schedule?.priority ?? automaticPriority(input));
      const precedenceBySpeed: DesignerPriority[] = ["priority", "rush", "pending", "standard"];
      const serviceLevel = precedenceBySpeed.find(level => priorities.includes(level)) ?? "standard";
      const tagged = stage ? await setThreadStageTag(threadId, stage, { serviceLevel, deadline }) : true;
      // Keep the manual "refresh quietly" operation silent. A newer revision
      // arriving during a quiet repair still gets its usual change notification.
      const changes = new Map<string, { context: ScheduleContext; reference: string }>();
      if (!options.quiet || pass > 0) {
        for (const { context, input } of active) {
          if (context) changes.set(context.key, { context, reference: input.order?.reference ?? input.design!.reference });
        }
      }
      const notified = !changes.size || await syncDesignerNotices(threadId, changes, deadline);
      result.ok = tagged && notified && result.summaries.every((summary) => summary.messageId && summary.pinned && !summary.reason);
      if (!notified) result.reason = "designer_alert_failed";
      else if (!tagged) result.reason = "tag_update_failed";
      else if (!result.ok) result.reason = result.summaries.find((summary) => summary.reason)?.reason ?? "summary_update_failed";
      const released = await db.update(summaries).set({ lockOwner: null, lockedUntil: null })
        .where(and(keyWhere(threadId, LEASE_KEY), eq(summaries.lockOwner, owner), eq(summaries.revision, revision))).returning();
      if (released.length) { leaseOwned = false; return result; }
      const [latest] = await db.select().from(summaries).where(keyWhere(threadId, LEASE_KEY));
      if (!latest || latest.lockOwner !== owner || !latest.lockedUntil || latest.lockedUntil <= new Date()) {
        return { ...result, ok: false, reason: "refresh_lease_lost" };
      }
      revision = latest.revision;
    }
    return { ...result, ok: false, reason: "newer_changes_pending_refresh" };
  } catch (error) {
    // Do not leak request bodies, private data, DB URLs, or credentials into logs.
    console.error("Discord current summary refresh failed", error instanceof Error ? error.name : "unknown");
    let cause: unknown = error;
    let missingTable = false;
    for (let depth = 0; depth < 5 && typeof cause === "object" && cause !== null; depth++) {
      if ("code" in cause && cause.code === "42P01") missingTable = true;
      cause = "cause" in cause ? cause.cause : null;
    }
    return { ...result, ok: false, reason: missingTable ? "summary_storage_unavailable" : "summary_sync_failed" };
  } finally {
    if (leaseOwned) {
      await db.update(summaries).set({ lockOwner: null, lockedUntil: null })
        .where(and(keyWhere(threadId, LEASE_KEY), eq(summaries.lockOwner, owner))).catch(() => {});
    }
  }
}

export async function refreshDiscordOrderSummary(orderId: string) {
  if (!dbEnabled()) return { ok: false, reason: "database_unavailable", summaries: [] } satisfies DiscordSummaryRefreshResult;
  try {
    const [order] = await getDb().select({ threadId: teamOrders.discordThreadId, designRequestId: teamOrders.designRequestId })
      .from(teamOrders).where(eq(teamOrders.id, orderId));
    const [design] = order?.designRequestId
      ? await getDb().select({ threadId: designRequests.discordThreadId }).from(designRequests).where(eq(designRequests.id, order.designRequestId)) : [];
    if (order?.threadId && design?.threadId && order.threadId !== design.threadId) {
      const results = await Promise.all([refreshDiscordThreadSummaries(order.threadId), refreshDiscordThreadSummaries(design.threadId)]);
      return results.find(result => !result.ok) ?? results[0];
    }
    return await refreshDiscordThreadSummaries(order?.threadId ?? design?.threadId);
  } catch { return { ok: false, reason: "summary_sync_failed", summaries: [] } satisfies DiscordSummaryRefreshResult; }
}

/** Retain the refresh promise after the route responds without adding Discord
 * latency to checkout, payment webhooks or customer changes. */
export function scheduleDiscordThreadSummaryRefresh(threadId?: string | null): void {
  if (!threadId || !dbEnabled() || !discordBotEnabled()) return;
  waitUntil(refreshDiscordThreadSummaries(threadId).catch(() => {}));
}

export function scheduleDiscordOrderSummaryRefresh(orderId: string): void {
  if (!orderId || !dbEnabled() || !discordBotEnabled()) return;
  waitUntil(refreshDiscordOrderSummary(orderId).catch(() => {}));
}

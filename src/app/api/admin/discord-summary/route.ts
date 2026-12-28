import { getScheduleContext } from "@/lib/designer-schedule-store";
import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { dbEnabled, getDb } from "@/db";
import { designRequests, teamOrders, teamOrderRoster } from "@/db/schema";
import { discordProjectSummaries } from "@/db/discord-summary-schema";
import { requireApiRole } from "@/lib/admin-auth";
import { discordBotEnabled } from "@/lib/discord-bot";
import { buildDiscordProjectSummary } from "@/lib/discord-project-summary-format";
import { refreshDiscordThreadSummaries } from "@/lib/discord-project-summary";

export const runtime = "nodejs";
export const maxDuration = 300;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const snowflake = /^\d{15,22}$/;
type ProjectInput = { teamOrderId?: string; designRequestId?: string };

function projectInput(value: unknown): ProjectInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const hasOrder = input.teamOrderId != null;
  const hasDesign = input.designRequestId != null;
  if (hasOrder === hasDesign) return null;
  const id = hasOrder ? input.teamOrderId : input.designRequestId;
  if (typeof id !== "string" || !uuid.test(id)) return null;
  return hasOrder ? { teamOrderId: id } : { designRequestId: id };
}

async function project(input: ProjectInput) {
  const orderId = input.teamOrderId;
  const designId = input.designRequestId;
  const db = getDb();
  const [order] = orderId ? await db.select().from(teamOrders).where(eq(teamOrders.id, orderId)).limit(1) : [];
  if (orderId && !order) return null;
  const linkedId = order?.designRequestId ?? designId;
  const [design] = linkedId ? await db.select().from(designRequests).where(eq(designRequests.id, linkedId)).limit(1) : [];
  if (designId && !design) return null;
  const context = await getScheduleContext(input);
  const roster = order ? await db.select().from(teamOrderRoster).where(eq(teamOrderRoster.teamOrderId, order.id)).orderBy(asc(teamOrderRoster.position)) : [];
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com").replace(/\/$/, "");
  return {
    threadId: order?.discordThreadId ?? design?.discordThreadId,
    projectKey: order ? `order:${order.id}` : `design:${design!.id}`,
    sourceUpdatedAt: new Date(Math.max(order?.updatedAt.getTime() ?? 0, design?.updatedAt.getTime() ?? 0, context?.updatedAt?.getTime() ?? 0)),
    preview: buildDiscordProjectSummary({ order, design, roster, schedule: context?.schedule,
      ...(order ? { adminOrderUrl: `${site}/admin/team-order/${order.id}` } : {}),
      ...(design ? { adminDesignUrl: `${site}/admin/design-requests/${design.id}` } : {}),
    }),
  };
}

export async function GET(request: Request) {
  const auth = await requireApiRole("money");
  if (!auth.ok) return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  const params = new URL(request.url).searchParams;
  const input = projectInput({ teamOrderId: params.get("teamOrderId"), designRequestId: params.get("designRequestId") });
  if (!input || params.getAll("teamOrderId").length > 1 || params.getAll("designRequestId").length > 1) return NextResponse.json({ error: "Choose exactly one valid order or design request ID." }, { status: 400 });
  let current: Awaited<ReturnType<typeof project>>;
  try { current = await project(input); }
  catch { return NextResponse.json({ error: "Could not load the current order or design summary. Please try again." }, { status: 503 }); }
  if (!current) return NextResponse.json({ error: "Order or design request not found." }, { status: 404 });
  let sync = null;
  let storageReady = true;
  try {
    if (current.threadId) {
      const [saved] = await getDb().select().from(discordProjectSummaries).where(and(
        eq(discordProjectSummaries.threadId, current.threadId), eq(discordProjectSummaries.projectKey, current.projectKey),
      )).limit(1);
      sync = saved ? { messageId: saved.messageId, pinned: saved.pinned, syncedAt: saved.syncedAt?.toISOString(), sourceUpdatedAt: saved.sourceUpdatedAt?.toISOString(), lastError: saved.lastError, needsReconciliation: saved.createPending } : null;
    }
  } catch { storageReady = false; }
  const guild = process.env.DISCORD_GUILD_ID;
  const discordUrl = guild && snowflake.test(guild) && current.threadId && snowflake.test(current.threadId)
    ? `https://discord.com/channels/${guild}/${current.threadId}${sync?.messageId && snowflake.test(sync.messageId) ? `/${sync.messageId}` : ""}` : undefined;
  return NextResponse.json({ ...current, sync, discordUrl, botConfigured: discordBotEnabled(), storageReady }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireApiRole("money");
  if (!auth.ok) return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  if (!dbEnabled()) return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  const body = await request.json().catch(() => null);
  const input = projectInput(body);
  if (!input) return NextResponse.json({ error: "Choose exactly one valid order or design request ID." }, { status: 400 });
  if (!discordBotEnabled()) return NextResponse.json({ error: "Discord bot is not configured.", reason: "bot_unavailable", ok: false }, { status: 503 });
  let current: Awaited<ReturnType<typeof project>>;
  try { current = await project(input); }
  catch { return NextResponse.json({ error: "Could not load the current order or design summary. Please try again." }, { status: 503 }); }
  if (!current) return NextResponse.json({ error: "Order or design request not found." }, { status: 404 });
  if (!current.threadId || !snowflake.test(current.threadId)) return NextResponse.json({ error: "No valid existing Discord thread is linked. Link the design request or submit the roster first." }, { status: 409 });
  try {
    // Fail before invoking the external refresh when integration storage is
    // unavailable; this endpoint never creates an ad-hoc fallback message.
    await getDb().select({ messageId: discordProjectSummaries.messageId }).from(discordProjectSummaries).where(and(
      eq(discordProjectSummaries.threadId, current.threadId), eq(discordProjectSummaries.projectKey, current.projectKey),
    )).limit(1);
  } catch { return NextResponse.json({ error: "Discord summary storage is unavailable. Check the deployment migration before refreshing.", reason: "summary_storage_unavailable", ok: false }, { status: 503 }); }
  try {
    const result = await refreshDiscordThreadSummaries(current.threadId, { quiet: true });
    return NextResponse.json(result, { status: result.ok ? 200 : result.reason === "refresh_in_progress" ? 409 : ["database_unavailable", "summary_storage_unavailable", "bot_unavailable"].includes(result.reason ?? "") ? 503 : 502 });
  } catch { return NextResponse.json({ error: "Discord refresh could not be confirmed. Check the saved sync status before trying again.", reason: "summary_sync_failed", ok: false }, { status: 502 }); }
}

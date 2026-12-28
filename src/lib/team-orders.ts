import { approvedDesignColors, approvedDesignOptions } from "@/lib/approved-design-options";
import { pantsRosterIssue } from "@/lib/roster-validation";
import { approvedJerseyKey } from "@/lib/design-jersey";
import { approvedMockupImages } from "@/lib/design-requests";
import { randomUUID } from "node:crypto";
import { eq, and, ne, asc, isNull, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { teamOrders, teamOrderRoster, designRequests, crmActivity } from "@/db/schema";
import {
  notDesignerMade,
  defaultRequiresNames,
  itemKeysFromDesignProducts,
  fabricFor,
  resolveJerseyMaterial,
} from "@/lib/order-items";
import type { CustomerOrderSpec } from "@/lib/order-spec";
import { defaultNamePlacement, isNamePlacement, namePlacementInstructions, namePlacementLabel, resolveNamePlacement, type NamePlacement } from "@/lib/name-placement";

/** Discord is a projection, never a condition for saving an order change. */
async function scheduleCurrentSummary(orderId: string) {
  try {
    const { scheduleDiscordOrderSummaryRefresh } = await import("@/lib/discord-project-summary");
    scheduleDiscordOrderSummaryRefresh(orderId);
  } catch {
    console.error("Discord summary refresh could not be scheduled");
  }
}

export type JerseyLine = {
  id: string;
  name: string;
  number: string;
  size: string;
  color: string;
  verifiedAt: Date | null;
  sheet: string | null;
  quantity?: number;
};

export type NewTeamOrder = {
  reorder?: { reference:string; actor:string; roster:(typeof teamOrderRoster.$inferSelect)[];
    approvedDesignUrl:string|null; instructions:string; localPickup:boolean };
  teamName: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  sport?: string;
  jerseyStyle?: string;
  jerseyMaterial?: string;
  items?: string[];
  designRequestId?: string;
  approvedDesignUrl?: string | null;
  /** Staff-confirmed paid upgrade: omit all Slugger branding from production. */
  whiteLabel?: boolean;
  /** Discord home for this order. Usually the linked design's forum thread. */
  discordThreadId?: string;
  // Inherited from a rush design request: flags the flat $100 rush fee.
  rushShipping?: boolean;
  /** Customer-selected fulfillment method. Local pickup never carries a
   * shipping charge or requires a delivery address. */
  localPickup?: boolean;
  /** Explicit timeline facts for an order entered by staff rather than the
   * customer workflow. All fields are validated together upstream. */
  manualTimeline?: {
    startAt: Date;
    tier: "standard" | "rush" | "priority";
    requestedInHandAt: Date;
    customerDatePromised: boolean;
    promisedInHandAt?: Date;
    priorityFeeCents?: number;
  };
  // Active SMS opt-in checked on the order form.
  smsOptIn?: boolean;
  // Names/nicknames: no-names item defaults remain unchanged.
  requiresNames?: boolean;
  namePlacement?: NamePlacement;
};

export type RosterInput = {
  playerName?: string;
  playerNumber?: string;
  size?: string;
  sizes?: Record<string, string>;
  notes?: string;
  design?: string;
  quantity?: number;
};

type ApprovedDesignOrderInput = {
  id: string;
  approvedDesignUrl?: string | null;
  teamName: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string | null;
  sport?: string | null;
  jerseyStyle?: string | null;
  productTypes?: string[] | null;
  vision?: string | null;
  aiDesignState?: unknown;
  discordThreadId?: string | null;
  rush?: boolean | null;
  smsOptInAt?: Date | null;
  whiteLabel?: boolean | null;
};

/** Map a design brief to the exact billable order items. Shared by customer
 * and staff approval so both paths provision the same kind of order. */
export function itemsForDesignRequest(request: Pick<ApprovedDesignOrderInput, "productTypes" | "vision" | "sport" | "jerseyStyle" | "aiDesignState">): string[] {
  let items = itemKeysFromDesignProducts(request.productTypes);
  if (!items.length) items = ["jersey"];
  const state = request.aiDesignState as { style?: string; sport?: string } | null;
  const hint = `${request.vision ?? ""} ${state?.style ?? ""} ${state?.sport ?? ""} ${request.sport ?? ""} ${(request.productTypes ?? []).join(" ")}`.toLowerCase();
  if (items.includes("cheer_uniform") && /rhinestone|bling|crystal/.test(hint)) {
    items = items.map((key) => (key === "cheer_uniform" ? "cheer_uniform_rhinestone" : key));
  }
  // A reference to another sport in the artwork brief must not reprice the
  // selected jersey. Fall back to free text only for older, unspecified briefs.
  const sport = request.sport?.trim().toLowerCase();
  const jerseyHint = sport && sport !== "other" ? sport : hint;
  const jerseyKey = approvedJerseyKey(request.jerseyStyle) ??
    (/hockey/.test(jerseyHint) ? "hockey_jersey" : /flag[ _-]*football/.test(jerseyHint) ? "flag_football_jersey" : "jersey");
  return items.map(key => key === "jersey" ? jerseyKey : key);
}

/** Idempotently create the roster/order that belongs to an approved design. */
export async function provisionTeamOrderForApprovedDesign(request: ApprovedDesignOrderInput) {
  const existing = await getByDesignRequestId(request.id);
  if (existing) return existing;
  const state = request.aiDesignState as { sport?: string; style?: string } | null;
  await createTeamOrder({
    teamName: request.teamName,
    contactName: request.contactName,
    contactEmail: request.contactEmail,
    contactPhone: request.contactPhone ?? undefined,
    sport: request.sport ?? undefined,
    jerseyStyle: request.jerseyStyle ?? undefined,
    jerseyMaterial: approvedJerseyKey(request.jerseyStyle) ? undefined : fabricFor(
      request.jerseyStyle,
      request.sport,
      state?.sport,
      state?.style,
      request.vision,
      ...(request.productTypes ?? []),
    ),
    items: itemsForDesignRequest(request),
    designRequestId: request.id,
    approvedDesignUrl: request.approvedDesignUrl,
    whiteLabel: Boolean(request.whiteLabel),
    discordThreadId: request.discordThreadId ?? undefined,
    rushShipping: Boolean(request.rush),
    smsOptIn: Boolean(request.smsOptInAt),
  });
  return getByDesignRequestId(request.id);
}

type CustomerRosterLockable = {
  status: string;
  depositPaidAt?: Date | null;
  invoicePaidAt?: Date | null;
};

/** Customer roster changes stop the instant production is funded. Keep this
 * server-side and reuse it in every token-authenticated mutation so a stale
 * browser tab cannot bypass the lock. Staff may still make an exceptional
 * correction through the consolidated bulk-update path below. */
export function customerRosterLockMessage(order: CustomerRosterLockable): string | null {
  if (order.status === "cancelled") return "This order was cancelled, so its roster is locked.";
  if (order.status === "shipped") return "This order has already shipped, so its roster is locked.";
  if (order.depositPaidAt || order.invoicePaidAt || order.status === "in_production" || order.status === "paid") {
    return "Your deposit has been received and production has started, so this roster is locked. Contact Slugger Athletics if an urgent correction is needed.";
  }
  return null;
}

function ref() {
  return `TO-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

/** Coach creates a collecting order; returns tokens for the share + manage links. */
type ManualDraft = {
  design: typeof designRequests.$inferSelect;
  revision: string;
  actor: string;
  unitCents: number;
  instructions: string;
  proofs: { label: string; url: string }[];
  roster: { name: string; number: string; sizes: { jersey: string }; design: string; notes?: string }[];
};

export async function createTeamOrder(input: NewTeamOrder, draft?: ManualDraft) {
  if (draft && (input.reorder || input.manualTimeline || input.designRequestId !== draft.design.id)) {
    throw new Error("A deposit draft requires its own current design.");
  }
  const db = getDb();
  if (input.namePlacement !== undefined && !isNamePlacement(input.namePlacement)) {
    throw new Error("Choose a valid name placement.");
  }
  if (input.namePlacement !== undefined && input.requiresNames !== undefined && input.requiresNames !== (input.namePlacement !== "none")) {
    throw new Error("Name placement and names setting must agree.");
  }
  const namesEnabled = input.requiresNames ?? defaultRequiresNames(input.items);
  const namePlacement = input.namePlacement ?? defaultNamePlacement(input.sport, namesEnabled);
  const selfEntryToken = randomUUID().replace(/-/g, "");
  const manageToken = randomUUID().replace(/-/g, "");
  const reference = ref();

  const id=randomUUID();
  const copy=input.reorder;
  const insert=db
    .insert(teamOrders)
    .values({
      // Lock the reviewed design in the same transaction as the import. A stale
      // version or a competing order returns NULL for the required primary key,
      // rolling back the entire batch, including proof and audit changes.
      id: draft ? sql`(select ${id}::uuid from design_requests d
        where d.id = ${draft.design.id} and d.xmin::text = ${draft.revision}
        and not exists (select 1 from team_orders t where t.design_request_id = d.id)
        for update)` : id,
      reference,
      status: draft ? "draft" : copy ? "in_production" : "collecting",
      approvedDesignUrl: copy ? copy.approvedDesignUrl : input.approvedDesignUrl,
      customJerseyCents: draft?.unitCents,
      source: draft ? "Manual entry · deposit first" : copy ? "Reorder "+copy.reference : undefined,
      specialInstructions: draft?.instructions || copy?.instructions || undefined,
      teamName: input.teamName,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      sport: input.sport,
      jerseyStyle: input.jerseyStyle,
      // Never blanket-default to Mesh: derive the actual production fabric
      // from the style and sport when the customer has not chosen one.
      // Hockey sweaters and stretch flag tops are dedicated items, not a
      // standard mesh shirt. They do not have a separate fabric selection.
      jerseyMaterial: approvedJerseyKey(input.jerseyStyle) && !input.items?.includes("jersey") ? null :
        resolveJerseyMaterial(input.jerseyMaterial, input.jerseyStyle, input.sport) ??
        fabricFor(input.jerseyStyle, input.sport),
      items: input.items?.length ? input.items : ["jersey"],
      designRequestId: input.designRequestId,
      whiteLabel: input.whiteLabel ?? false,
      discordThreadId: input.discordThreadId,
      rushShipping: input.rushShipping ?? false,
      localPickup: copy?.localPickup ?? input.localPickup ?? false,
      manualEntryAt: draft || input.manualTimeline ? new Date() : undefined,
      timelineStartAt: input.manualTimeline?.startAt,
      turnaroundTier: draft ? "standard" : input.manualTimeline?.tier,
      requestedInHandAt: input.manualTimeline?.requestedInHandAt,
      customerDatePromised: input.manualTimeline?.customerDatePromised ?? false,
      promisedInHandAt: input.manualTimeline?.promisedInHandAt,
      priorityFeeCents: input.manualTimeline?.priorityFeeCents ?? 0,
      requiresNames: namePlacement !== "none",
      namePlacement,
      smsOptInAt: input.smsOptIn ? new Date() : undefined,
      selfEntryToken,
      manageToken,
      selfEntryOpen: !copy && !draft,
    })
    .returning();

  if (draft) {
    const { design, proofs, roster, actor } = draft;
    const urls = proofs.map(p => p.url);
    const previous = [...new Set([...(design.proofImages ?? []), ...(design.proofReviewUrls ?? []),
      ...(design.supersededProofUrls ?? [])])];
    // Stage the replacement set for review. Never change approvals, delivery
    // timestamps or follow-up counters when saving an internal draft.
    const stage = db.update(designRequests).set({
      proofImages: [...new Set([...previous, ...urls])],
      proofReviewUrls: urls,
      supersededProofUrls: previous.filter(url => !urls.includes(url)),
      proofLabels: { ...design.proofLabels, ...Object.fromEntries(proofs.map(p => [p.url, p.label])) },
      updatedAt: new Date(),
    }).where(eq(designRequests.id, design.id));
    const rows = db.insert(teamOrderRoster).values(roster.map((row, position) => ({
      teamOrderId: id, playerName: row.name || null, playerNumber: row.number || null,
      size: row.sizes.jersey, sizes: row.sizes, notes: row.notes, design: row.design,
      quantity: 1, position, filledBy: "coach",
    })));
    const event = db.insert(crmActivity).values({
      email: input.contactEmail.toLowerCase(), actor, action: "Manual deposit draft created",
      detail: { order: reference, note: [
        design.reference, roster.length + " jerseys at " + draft.unitCents + " cents each",
        "Proofs staged for review: " + proofs.map(p => p.label).join(", "),
        "Standard after payment, ASAP, no promised date. No notification sent.",
      ].join(" · ") },
    });
    await db.batch([insert, stage, rows, event]);
  } else if(copy){
    const event=db.insert(crmActivity).values({email:input.contactEmail.trim().toLowerCase(),actor:copy.actor,
      action:"Reorder created",detail:{order:reference,note:"Copied "+copy.reference+" · "+copy.roster.length+" roster rows"}});
    if(copy.roster.length){
      const rows=db.insert(teamOrderRoster).values(copy.roster.map(r=>({
        teamOrderId:id,playerName:r.playerName,playerNumber:r.playerNumber,size:r.size,sizes:r.sizes,
        style:r.style,notes:r.notes,design:r.design,quantity:r.quantity,position:r.position,filledBy:"coach"
      })));
      await db.batch([insert,rows,event]);
    }else await db.batch([insert,event]);
  }else await insert;
  return { id, reference, selfEntryToken, manageToken };
}

/** Compatibility for older clients; do not turn an explicit Front into Back. */
export async function setRequiresNames(orderId: string, requiresNames: boolean) {
  const order = await getById(orderId);
  if (!order) throw new Error("Order not found.");
  if (requiresNames === order.requiresNames) return;
  await setNamePlacement(orderId, requiresNames ? (resolveNamePlacement(order) === "front" ? "front" : "back") : "none");
}

export class NamePlacementChangeError extends Error {}

export type NamePlacementExpectation = {
  namePlacement: NamePlacement | null;
  requiresNames: boolean;
  updatedAt?: Date;
};

/** Optimistic version guard for long-running QA and final roster acceptance. */
function unchangedNamePlacement(expected?: NamePlacementExpectation) {
  if (!expected) return undefined;
  return and(
    sql`${teamOrders.namePlacement} IS NOT DISTINCT FROM ${expected.namePlacement}`,
    eq(teamOrders.requiresNames, expected.requiresNames),
    // JS dates have millisecond precision; postgres defaults can have micros.
    expected.updatedAt ? sql`date_trunc('milliseconds', ${teamOrders.updatedAt}) = ${expected.updatedAt.toISOString()}::timestamptz` : undefined,
  );
}

/** The customer lock is checked both here and in the atomic write, so a
 * payment received during the request cannot be bypassed. Names and accepted
 * specs are never erased. Placement changes invalidate every print QA result. */
export async function setNamePlacement(orderId: string, placement: NamePlacement) {
  if (!isNamePlacement(placement)) throw new Error("Choose a valid name placement.");
  const order = await getById(orderId);
  if (!order) throw new Error("Order not found.");
  const lock = customerRosterLockMessage(order);
  if (lock) throw new NamePlacementChangeError(lock);
  if (order.namePlacement === placement && order.requiresNames === (placement !== "none")) {
    return { changed: false, namePlacement: placement, requiresNames: placement !== "none" };
  }
  const db = getDb();
  const result = await db.execute(sql`
    WITH changed AS (
      UPDATE team_orders
      SET name_placement = ${placement}, requires_names = ${placement !== "none"},
          print_file_verification = NULL, print_file_verified_at = NULL, updated_at = now()
      WHERE id = ${orderId}::uuid
        AND deposit_paid_at IS NULL AND invoice_paid_at IS NULL
        AND status NOT IN ('cancelled', 'shipped', 'in_production', 'paid')
        AND name_placement IS NOT DISTINCT FROM ${order.namePlacement}
        AND requires_names = ${order.requiresNames}
      RETURNING id
    ), reset_rows AS (
      UPDATE team_order_roster SET print_verified_at = NULL, print_verified_sheet = NULL
      WHERE team_order_id IN (SELECT id FROM changed)
      RETURNING id
    ), reset_addons AS (
      UPDATE team_order_addons SET print_verified_at = NULL
      WHERE team_order_id IN (SELECT id FROM changed)
      RETURNING id
    )
    SELECT id, (SELECT count(*) FROM reset_rows) AS reset_count,
      (SELECT count(*) FROM reset_addons) AS reset_addon_count FROM changed
  `);
  if (!result.rows.length) {
    throw new NamePlacementChangeError("This order changed or was paid while saving. Refresh before changing name placement.");
  }
  // Existing production threads get one clear setting update, not per-row
  // alerts. New collecting orders carry this into the final roster message.
  if (order.discordThreadId && !["draft", "collecting"].includes(order.status)) {
    try {
      const { postDesignThreadUpdate } = await import("@/lib/discord");
      const next = { requiresNames: placement !== "none", namePlacement: placement };
      const notified = await postDesignThreadUpdate({
        threadId: order.discordThreadId,
        title: `Name placement updated — ${order.teamName} (${order.reference})`,
        description: `**${namePlacementLabel(order)} → ${namePlacementLabel(next)}**\n${namePlacementInstructions(next)}\n\nAll print-file QA was reset. Recheck the approved proof and roster before printing.`,
        mention: true,
      });
      if (!notified) console.error("Name placement Discord update was not delivered for order", order.id);
    } catch (error) {
      console.error("Name placement Discord update failed:", error);
    }
  }
  await scheduleCurrentSummary(orderId);
  return { changed: true, namePlacement: placement, requiresNames: placement !== "none" };
}

/** Customer-selected jersey fabric. This is deliberately editable only before
 * payment; after the deposit the same production lock as roster edits applies. */
export async function setJerseyMaterial(orderId: string, jerseyMaterial: string) {
  const db = getDb();
  await db
    .update(teamOrders)
    .set({ jerseyMaterial, updatedAt: new Date() })
    .where(eq(teamOrders.id, orderId));
  await scheduleCurrentSummary(orderId);
}

export async function getBySelfEntryToken(token: string) {
  const db = getDb();
  const [row] = await db.select().from(teamOrders).where(eq(teamOrders.selfEntryToken, token)).limit(1);
  return row ?? null;
}

export async function getByManageToken(token: string) {
  const db = getDb();
  const [row] = await db.select().from(teamOrders).where(eq(teamOrders.manageToken, token)).limit(1);
  return row ?? null;
}

/** Staff/designer admin workflows identify an order by its ordinary id so the
 * customer management token never has to cross the server/client boundary. */
export async function getById(id: string) {
  const db = getDb();
  const [row] = await db.select().from(teamOrders).where(eq(teamOrders.id, id)).limit(1);
  return row ?? null;
}

async function readDesignerSchedule(teamOrderId: string) {
  if (!process.env.DISCORD_DESIGN_REQUESTS_WEBHOOK_URL) return null;
  try {
    const { getDesignerSchedule } = await import("@/lib/designer-schedule-store");
    return await getDesignerSchedule({ teamOrderId });
  } catch {
    // A schedule lookup must never prevent a payment or roster notification.
    console.error("Discord designer schedule unavailable at handoff");
    return null;
  }
}

/** Read the schedule alongside the thread lookup and reuse it if this is
 * the first post. Add-on payment and designer messages share this snapshot. */
export async function teamOrderDiscordHandoff(orderId: string) {
  const schedule = readDesignerSchedule(orderId);
  const discordThreadId = await ensureTeamOrderDiscordThread(orderId, schedule);
  return { discordThreadId, designerSchedule: await schedule };
}

/** Resolve the single Discord home for a custom order.
 *
 * Linked orders reuse their design request's thread. Standalone/manual orders
 * get their own thread in the Design Requests forum. The result is persisted
 * on team_orders so payments, add-ons, QA, notes, and shipping never have to
 * guess a destination or create duplicate posts. */
export async function ensureTeamOrderDiscordThread(orderId: string, schedule?: ReturnType<typeof readDesignerSchedule>): Promise<string | null> {
  const db = getDb();
  const [order] = await db
    .select({
      id: teamOrders.id,
      reference: teamOrders.reference,
      teamName: teamOrders.teamName,
      designRequestId: teamOrders.designRequestId,
      discordThreadId: teamOrders.discordThreadId,
    })
    .from(teamOrders)
    .where(eq(teamOrders.id, orderId))
    .limit(1);
  if (!order) return null;
  if (order.discordThreadId) return order.discordThreadId;

  let threadId: string | null = null;
  if (order.designRequestId) {
    const [design] = await db
      .select({ discordThreadId: designRequests.discordThreadId })
      .from(designRequests)
      .where(eq(designRequests.id, order.designRequestId))
      .limit(1);
    threadId = design?.discordThreadId ?? null;
  }

  if (!threadId) {
    const { createDesignThread } = await import("@/lib/discord");
    threadId = await createDesignThread({
      title: `${order.teamName} (${order.reference})`,
      designerSchedule: await (schedule ?? readDesignerSchedule(orderId)),
      description: order.designRequestId
        ? "Custom order linked to this design request."
        : "Custom order entered without a prior website design request.",
    });
    if (threadId && order.designRequestId) {
      await db
        .update(designRequests)
        .set({ discordThreadId: threadId, updatedAt: new Date() })
        .where(eq(designRequests.id, order.designRequestId));
    }
  }

  if (threadId) {
    await db
      .update(teamOrders)
      .set({ discordThreadId: threadId, updatedAt: new Date() })
      .where(eq(teamOrders.id, order.id));
    await scheduleCurrentSummary(order.id);
  }
  return threadId;
}

/** The team order (if any) that fulfills a given design request. Used by the
 *  designer-facing print-file QA so they can verify against the roster the
 *  team submitted, without exposing the QA tool to the coach. */
/** Duplicate/related-order guard: other (non-cancelled) team orders that share
 *  this order's contact (email OR last-10 phone). Self-serve customers often
 *  re-run the order form instead of editing, spinning up duplicates - this
 *  surfaces them so staff can merge or delete. Not a hard block: some teams
 *  legitimately place separate orders (e.g. jerseys + pullovers), so we flag
 *  rather than prevent. `likelyDuplicate` marks the high-signal case (same
 *  team, unpaid). */
export type RelatedOrder = {
  id: string;
  reference: string;
  teamName: string;
  status: string;
  createdAt: Date | null;
  players: number;
  hasDesign: boolean;
  paid: boolean;
  likelyDuplicate: boolean;
};

export async function findRelatedOrdersByContact(opts: {
  excludeId: string;
  email?: string | null;
  phone?: string | null;
  teamName?: string | null;
}): Promise<RelatedOrder[]> {
  const db = getDb();
  const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const email = norm(opts.email);
  const phone10 = (opts.phone ?? "").replace(/\D/g, "").slice(-10);
  const team = norm(opts.teamName);
  if (!email && !phone10) return [];

  const rows = await db.select().from(teamOrders);
  const matches = rows.filter(
    (o) =>
      o.id !== opts.excludeId &&
      o.status !== "cancelled" &&
      ((email && norm(o.contactEmail) === email) ||
        (phone10 && (o.contactPhone ?? "").replace(/\D/g, "").slice(-10) === phone10)),
  );

  const out: RelatedOrder[] = [];
  for (const o of matches) {
    const roster = await getRoster(o.id);
    const paid = Boolean(o.depositPaidAt || o.invoicePaidAt);
    out.push({
      id: o.id,
      reference: o.reference,
      teamName: o.teamName,
      status: o.status,
      createdAt: o.createdAt,
      players: roster.length,
      hasDesign: Boolean(o.designRequestId),
      paid,
      // High-signal duplicate: same team name, not paid yet.
      likelyDuplicate: !paid && Boolean(team) && norm(o.teamName) === team,
    });
  }
  return out.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

const ORDER_STAGE_RANK = ["draft", "collecting", "submitted", "quoted", "in_production", "paid", "shipped"];

export async function getByDesignRequestId(designRequestId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(teamOrders)
    .where(and(eq(teamOrders.designRequestId, designRequestId), isNull(teamOrders.archivedAt)));
  if (!rows.length) return null;
  // A design can accidentally have more than one linked order (e.g. a stray
  // early duplicate + the real one). Return the order FURTHEST along - by
  // pipeline stage, then by having an invoice, then most recent - so a
  // collecting duplicate never hides the invoiced order on the customer's page.
  return [...rows].sort((a, b) => {
    const r = ORDER_STAGE_RANK.indexOf(b.status) - ORDER_STAGE_RANK.indexOf(a.status);
    if (r) return r;
    const inv = Number(Boolean(b.invoiceUrl)) - Number(Boolean(a.invoiceUrl));
    if (inv) return inv;
    return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
  })[0];
}

export async function getRoster(teamOrderId: string) {
  const db = getDb();
  return db
    .select()
    .from(teamOrderRoster)
    .where(eq(teamOrderRoster.teamOrderId, teamOrderId))
    .orderBy(asc(teamOrderRoster.position), asc(teamOrderRoster.createdAt));
}

/** Printable jerseys on a team order (one line per roster row) for per-jersey
 *  print-file QA. Excludes in-house pieces (hats). Sized blank Extras still
 *  require QA even when they have neither a printed name nor a number. */
export async function getPrintableJerseys(teamOrderId: string): Promise<JerseyLine[]> {
  const rows = await getRoster(teamOrderId);
  return rows
    .filter((r) => {
      const hasPrinted = (r.size ?? "").trim() || Object.entries(r.sizes ?? {}).some(([k, v]) => !notDesignerMade(k) && (v ?? "").trim());
      return hasPrinted;
    })
    .map((r) => {
      const sized = Object.entries(r.sizes ?? {}).find(([k, v]) => !notDesignerMade(k) && (v ?? "").trim());
      return {
        id: r.id,
        name: (r.playerName ?? "").trim(),
        number: (r.playerNumber ?? "").trim(),
        size: (r.sizes?.jersey ?? sized?.[1] ?? r.size ?? "").trim(),
        color: (r.design ?? r.notes ?? "").trim(),
        verifiedAt: r.printVerifiedAt,
        sheet: r.printVerifiedSheet,
        quantity: r.quantity ?? 1,
      };
    });
}

/** Mark specific jerseys verified against a sheet, then recompute the order's
 *  overall print-file gate (all printable jerseys verified => set). */
export async function markJerseysVerified(teamOrderId: string, rowIds: string[], sheetUrl: string, expected?: NamePlacementExpectation): Promise<void> {
  const db = getDb();
  if (rowIds.length) {
    // Lock the parent while recording row QA. A placement update locks the
    // same parent first and then resets these rows, so it cannot be overtaken.
    const verified = await db.execute(sql`
      WITH checked_order AS (
        SELECT ${teamOrders.id} FROM ${teamOrders}
        WHERE ${teamOrders.id} = ${teamOrderId}::uuid
          AND ${unchangedNamePlacement(expected) ?? sql`true`}
        FOR UPDATE
      ), verified_rows AS (
        UPDATE ${teamOrderRoster}
        SET print_verified_at = now(), print_verified_sheet = ${sheetUrl}
        WHERE ${teamOrderRoster.teamOrderId} IN (SELECT id FROM checked_order)
          AND ${inArray(teamOrderRoster.id, rowIds)}
        RETURNING id
      )
      SELECT id, (SELECT count(*) FROM verified_rows) AS verified_count FROM checked_order
    `);
    if (!verified.rows.length) throw new NamePlacementChangeError("The order changed during print verification. Re-run QA against its current name placement and roster.");
  }
  const all = await getPrintableJerseys(teamOrderId);
  const allVerified = all.length > 0 && all.every((j) => j.verifiedAt);
  const [saved] = await db.update(teamOrders)
    .set({ printFileVerifiedAt: allVerified ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(teamOrders.id, teamOrderId), unchangedNamePlacement(expected)))
    .returning({ id: teamOrders.id });
  if (!saved) throw new NamePlacementChangeError("The order changed during print verification. Re-run QA before printing.");
  await scheduleCurrentSummary(teamOrderId);
}

/** Other active team orders that share this order's design (same physical
 *  print sheet - e.g. coaches ordered on their own order). Lets the print-file
 *  QA UI surface "these sibling orders also need verifying" so no piece on the
 *  shared sheet gets missed. Returns only orders that have printable jerseys. */
export async function getSiblingPrintOrders(designRequestId: string, excludeId: string) {
  const db = getDb();
  const sibs = await db
    .select({ id: teamOrders.id, reference: teamOrders.reference, teamName: teamOrders.teamName, contactName: teamOrders.contactName, status: teamOrders.status })
    .from(teamOrders)
    .where(and(eq(teamOrders.designRequestId, designRequestId), ne(teamOrders.id, excludeId), isNull(teamOrders.archivedAt)));
  const out: { id: string; reference: string; label: string; status: string; total: number; verified: number }[] = [];
  for (const s of sibs) {
    const jerseys = await getPrintableJerseys(s.id);
    if (jerseys.length === 0) continue;
    out.push({
      id: s.id,
      reference: s.reference,
      label: s.teamName.trim() || s.contactName,
      status: s.status,
      total: jerseys.length,
      verified: jerseys.filter((j) => j.verifiedAt).length,
    });
  }
  return out;
}

/** Full per-order print checklists for every OTHER active order on a design
 *  (identified only by its internal id + printable jerseys), so the designer's
 *  checklist page can verify the whole shared print sheet - players and the
 *  coaches/extras that were ordered separately - all in one place. */
export async function getSiblingChecklists(designRequestId: string, excludeId: string) {
  const db = getDb();
  const sibs = await db
    .select()
    .from(teamOrders)
    .where(and(eq(teamOrders.designRequestId, designRequestId), ne(teamOrders.id, excludeId), isNull(teamOrders.archivedAt)))
    .orderBy(asc(teamOrders.createdAt));
  const out: { id: string; reference: string; label: string; jerseys: Awaited<ReturnType<typeof getPrintableJerseys>> }[] = [];
  for (const s of sibs) {
    const jerseys = await getPrintableJerseys(s.id);
    if (!jerseys.length) continue;
    out.push({ id: s.id, reference: s.reference, label: s.teamName.trim() || s.contactName, jerseys });
  }
  return out;
}

/** Coach edits an existing roster row (size correction, name/number fix). Any
 *  change clears that jersey's print-file verification so QA re-checks it, and
 *  recomputes the order's overall print gate. Scoped to the order so a token
 *  can only touch its own rows. */
export async function updateRosterRow(teamOrderId: string, rowId: string, patch: RosterInput, options: { replaceSizes?: boolean } = {}): Promise<boolean> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(teamOrderRoster)
    .where(and(eq(teamOrderRoster.id, rowId), eq(teamOrderRoster.teamOrderId, teamOrderId)))
    .limit(1);
  if (!existing) return false;
  // The customer editor posts every field, including deselected items. Staff
  // corrections are partial patches and must retain the other garments.
  const replacing = options.replaceSizes && patch.sizes !== undefined;
  const sizes = replacing ? patch.sizes : patch.sizes ? { ...(existing.sizes ?? {}), ...patch.sizes } : existing.sizes;
  await db
    .update(teamOrderRoster)
    .set({
      playerName: patch.playerName ?? existing.playerName,
      playerNumber: patch.playerNumber ?? existing.playerNumber,
      sizes,
      size: sizes?.jersey ?? patch.size ?? (replacing ? null : existing.size),
      notes: patch.notes ?? existing.notes,
      design: patch.design ?? existing.design,
      quantity: patch.quantity != null ? Math.max(1, patch.quantity) : existing.quantity,
      // A corrected jersey must be re-verified against the print sheet.
      printVerifiedAt: null,
      printVerifiedSheet: null,
    })
    .where(eq(teamOrderRoster.id, rowId));
  // Recompute the order-wide print gate (a now-unverified row un-sets it).
  const all = await getPrintableJerseys(teamOrderId);
  const allVerified = all.length > 0 && all.every((j) => j.verifiedAt);
  await db.update(teamOrders).set({ printFileVerifiedAt: allVerified ? new Date() : null, updatedAt: new Date() }).where(eq(teamOrders.id, teamOrderId));
  return true;
}

export type BulkRosterUpdate = { rowId: string; patch: RosterInput };

/** Staff-only bulk correction path. It validates every target first, applies
 * all requested rows, resets print QA through updateRosterRow, then sends ONE
 * consolidated Discord summary instead of one @here alert per jersey. */
export async function updateRosterRowsBulkAndNotify(
  teamOrderId: string,
  updates: BulkRosterUpdate[],
): Promise<{ updated: number; notified: boolean; summary: string[] }> {
  if (!updates.length) return { updated: 0, notified: false, summary: [] };
  const db = getDb();
  const [order] = await db.select().from(teamOrders).where(eq(teamOrders.id, teamOrderId)).limit(1);
  if (!order) throw new Error("Team order not found.");

  const roster = await getRoster(teamOrderId);
  const byId = new Map(roster.map((row) => [row.id, row]));
  const uniqueIds = new Set(updates.map((update) => update.rowId));
  if (uniqueIds.size !== updates.length) throw new Error("A roster row was included more than once.");
  for (const update of updates) {
    const original = byId.get(update.rowId);
    if (!original) throw new Error("A requested roster row does not belong to this order.");
    const changes = Object.fromEntries(Object.entries(update.patch.sizes ?? {})
      .filter(([key, size]) => size !== original.sizes?.[key]));
    const issue = pantsRosterIssue({ sizes: changes }, order.items ?? ["jersey"]);
    if (issue) throw new Error((original.playerName || "Roster row") + " — " + issue);
  }

  const { buildRosterChangeReport, rosterReportPreview } = await import("@/lib/roster-change-report");
  const summary = buildRosterChangeReport(roster, updates);

  for (const update of updates) {
    const ok = await updateRosterRow(teamOrderId, update.rowId, update.patch);
    if (!ok) throw new Error("A roster row disappeared during the bulk update.");
  }

  const { postDesignThreadUpdate } = await import("@/lib/discord");
  const threadId = await ensureTeamOrderDiscordThread(teamOrderId);
  const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";
  const fullDescription = [
    `**${updates.length} roster ${updates.length === 1 ? "row" : "rows"} reviewed in one staff batch.** Changes below are grouped by piece. Apply them to the current order; earlier snapshots may be outdated.`,
    "",
    ...summary,
    "",
    "Print-file QA was reset for every affected jersey. Update the print file and re-run verification before printing.",
    `🔗 [Staff order record](${SITE}/admin/team-order/${order.id})`,
  ].join("\n");
  const needsAttachment = fullDescription.length > 3800;
  const notified = await postDesignThreadUpdate({
    threadId,
    title: `⚠️ BULK ROSTER UPDATE — ${order.teamName} (${order.reference})`,
    description: needsAttachment
      ? `**${updates.length} roster rows reviewed in one staff batch.**\n\n${rosterReportPreview(summary)}\n\n📎 **The attached change report is complete.** It includes every affected player, design, old value, and new value. Do not use this preview alone. Print-file QA was reset; update and re-verify the print file.\n\n[Staff order record](${SITE}/admin/team-order/${order.id})`
      : fullDescription,
    ...(needsAttachment ? { attachment: { filename: `${order.reference}-roster-changes.txt`, content: fullDescription } } : {}),
    mention: true,
    username: "Slugger Custom Orders",
  });
  return { updated: updates.length, notified, summary };
}

/** Coach removes a roster row. Scoped to the order. */
export async function deleteRosterRow(teamOrderId: string, rowId: string): Promise<boolean> {
  const db = getDb();
  const res = await db
    .delete(teamOrderRoster)
    .where(and(eq(teamOrderRoster.id, rowId), eq(teamOrderRoster.teamOrderId, teamOrderId)))
    .returning({ id: teamOrderRoster.id });
  if (res.length) {
    await db.update(teamOrders).set({ updatedAt: new Date() }).where(eq(teamOrders.id, teamOrderId));
  }
  return res.length > 0;
}

/** A player adds their own row via the self-entry link. */
export async function addRosterRow(teamOrderId: string, input: RosterInput, filledBy = "self") {
  const db = getDb();
  const existing = await getRoster(teamOrderId);
  const [row] = await db
    .insert(teamOrderRoster)
    .values({
      teamOrderId,
      playerName: input.playerName,
      playerNumber: input.playerNumber,
      size: input.sizes?.jersey ?? input.size,
      sizes: input.sizes,
      notes: input.notes,
      design: input.design,
      quantity: Math.max(1, input.quantity ?? 1),
      filledBy,
      position: existing.length,
    })
    .returning();
  return row;
}

/** Add a reviewed batch in one statement. Re-check payment and submission
 * while locking the order so a stale tab cannot add any rows after payment. */
export async function importCoachRoster(id: string, rows: RosterInput[], source: "coach" | "self" = "coach", expectedWhiteLabel?: boolean) {
  const result = await getDb().execute(sql`
    with target as (
      select id from team_orders where id = ${id} and status in ('draft', 'collecting')
        and deposit_paid_at is null and invoice_paid_at is null and archived_at is null
        and (${source} = 'coach' or self_entry_open)
        ${expectedWhiteLabel === undefined ? sql`` : sql`and white_label = ${expectedWhiteLabel}
          and invoice_url is null and full_invoice_url is null and balance_invoice_url is null`}
      for update
    )
    insert into team_order_roster
      (team_order_id, player_name, player_number, size, sizes, notes, design, quantity, filled_by, position)
    select target.id, entry->>'playerName', entry->>'playerNumber', coalesce(entry->'sizes'->>'jersey', entry->>'size'),
      entry->'sizes', entry->>'notes', entry->>'design', coalesce((entry->>'quantity')::integer, 1), ${source},
      coalesce((select max(position) + 1 from team_order_roster where team_order_id = target.id), 0) + n::integer - 1
    from target cross join jsonb_array_elements(${JSON.stringify(rows)}::jsonb) with ordinality as batch(entry, n)
    returning id
  `);
  return result.rows.length;
}

export type LinkedDesignPreview = {
  reference: string;
  status: string;
  approvedAt: Date | null;
  neededBy: Date | null;
  /** Approved image if status=approved, else most recent proof image. */
  imageUrl: string | null;
  /** True when the design hasn't been approved yet (we're showing latest proof). */
  pending: boolean;
  /** Approved swatches, or original brief colors for legacy proofs. */
  colors: string | null;
  /** All approved designs/colorways players can pick from (label + image + SKU). */
  designs: { label: string; image: string; sku: string | null }[];
};

/** Pull the design image to show on the join/manage pages so players + coaches
 *  visually verify they're on the right team's roster. Returns null if there's
 *  no linked design or nothing visual yet. */
export async function getLinkedDesignPreview(designRequestId: string | null | undefined): Promise<LinkedDesignPreview | null> {
  if (!designRequestId) return null;
  const db = getDb();
  const [d] = await db.select().from(designRequests).where(eq(designRequests.id, designRequestId)).limit(1);
  if (!d) return null;
  const approved = d.approvedDesignUrl ?? null;
  const currentProofs = d.proofReviewUrls?.length ? d.proofReviewUrls : d.proofImages ?? [];
  const latestProof = currentProofs.length ? currentProofs[currentProofs.length - 1] : null;
  // All approved colorways players can pick from - labeled from proofLabels
  // when set, otherwise "Design 1/2/…".
  const designs = approvedDesignOptions(approvedMockupImages(d), d.proofLabels, d.designSkus);
  return {
    reference: d.reference,
    status: d.status,
    approvedAt: d.approvedAt,
    neededBy: d.neededBy,
    imageUrl: approved ?? latestProof,
    // "ordered" comes AFTER approval - it's still an approved design.
    pending: d.status !== "approved" && d.status !== "ordered",
    colors: approvedDesignColors(d, designs),
    designs,
  };
}

/** Persist a print-file verification result. */
export async function savePrintFileVerification(
  teamOrderId: string,
  printFileUrls: string[],
  verification: NonNullable<typeof teamOrders.$inferSelect.printFileVerification>,
  expected?: NamePlacementExpectation,
) {
  const db = getDb();
  const [saved] = await db
    .update(teamOrders)
    .set({
      printFileUrl: printFileUrls[0] ?? null,
      printFileUrls,
      printFileVerification: verification,
      printFileVerifiedAt: verification.ok ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(and(eq(teamOrders.id, teamOrderId), unchangedNamePlacement(expected)))
    .returning({ id: teamOrders.id });
  if (!saved) throw new NamePlacementChangeError("The order changed during print verification. Re-run QA against its current name placement and roster.");
  await scheduleCurrentSummary(teamOrderId);
}

/** Designer logs the factory -> Slugger shipment. Internal only. */
export async function saveInboundTracking(
  teamOrderId: string,
  trackingNumber: string,
  carrier: string,
) {
  const db = getDb();
  await db
    .update(teamOrders)
    .set({
      inboundTrackingNumber: trackingNumber,
      inboundCarrier: carrier,
      inboundTrackingAddedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(teamOrders.id, teamOrderId));
  await scheduleCurrentSummary(teamOrderId);
}

/** Coach submits the order; records delivery-policy acceptance, locks
 * self-entry, and marks it submitted. Requiring the timestamp here prevents a
 * future submission path from silently skipping the acknowledgment. */
export async function submitTeamOrder(
  teamOrderId: string,
  deliveryTermsAcceptedAt: Date,
  specSnapshot: CustomerOrderSpec,
  expectedRush?: boolean,
  expectedNamePlacement?: NamePlacementExpectation,
  expectedWhiteLabel?: boolean,
) {
  const db = getDb();
  const [submitted] = await db
    .update(teamOrders)
    .set({
      status: "submitted",
      selfEntryOpen: false,
      deliveryTermsAcceptedAt,
      specConfirmedAt: new Date(),
      specSnapshot,
      submittedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(
      eq(teamOrders.id, teamOrderId),
      inArray(teamOrders.status, ["draft", "collecting"]),
      isNull(teamOrders.depositPaidAt), isNull(teamOrders.invoicePaidAt),
      isNull(teamOrders.invoiceUrl), isNull(teamOrders.fullInvoiceUrl),
      isNull(teamOrders.balanceInvoiceUrl),
      expectedWhiteLabel === undefined ? undefined : eq(teamOrders.whiteLabel, expectedWhiteLabel),
      expectedRush === undefined ? undefined : eq(teamOrders.rushShipping, expectedRush),
      unchangedNamePlacement(expectedNamePlacement),
    )).returning({ id: teamOrders.id });
  if (!submitted) throw new Error("The order changed. Refresh and review before submitting.");
}

import { itemLabel as _itemLabel } from "@/lib/order-items";

/** Roster rows -> invoice recap lines with the RIGHT size per item (not just
 *  jersey) and the colorway. A row can cover several items (jersey + hat);
 *  each sized item becomes its own recap line. Falls back to the legacy
 *  single `size` field / a plain jersey line. */
export function invoiceRosterEntries(
  roster: { playerName?: string | null; playerNumber?: string | null; size?: string | null; sizes?: Record<string, string> | null; design?: string | null; notes?: string | null; quantity?: number | null }[],
): { name: string; number: string; item: string; size: string; color: string }[] {
  const out: { name: string; number: string; item: string; size: string; color: string }[] = [];
  for (const r of roster) {
    const name = (r.playerName ?? "").trim();
    const number = (r.playerNumber ?? "").trim();
    // Colorway: the structured `design` label when a team has multiple
    // approved colorways, otherwise the per-player note (coaches often type
    // the color there, e.g. "TEAL" / "BLACK").
    const color = (r.design ?? "").trim() || (r.notes ?? "").trim();
    const sized = Object.entries(r.sizes ?? {}).filter(([, v]) => (v ?? "").trim());
    if (sized.length) {
      for (const [key, size] of sized) out.push({ name, number, item: _itemLabel(key), size: (size as string).trim(), color });
    } else if ((r.size ?? "").trim()) {
      out.push({ name, number, item: "Jersey", size: (r.size as string).trim(), color });
    }
  }
  return out;
}

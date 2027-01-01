import { artworkReviewMode, validArtworkSelection } from "@/lib/artwork-review";
import { randomUUID } from "node:crypto";
import type { AutomatedProofCandidate } from "@/lib/follow-ups";
import { approvedDesignOptions } from "@/lib/approved-design-options";
import { BRANDING_CONSENT_VERSION, brandingConsent } from "@/lib/branding-choice";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { eq, ne, and, or, asc, desc, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { designRequests, teamOrders, designLabVisitors, designLabRenders } from "@/db/schema";
import { UNRESPONSIVE_ARCHIVE_NOTE, isUnresponsiveArchiveNote } from "@/lib/proof-follow-up-policy";
import { getDesignRevisionLimit, MAX_REVISIONS } from "@/lib/design-revision-limits";
import { getDesignRevisionLockMessage } from "@/lib/design-revision-locks";
import { conceptConsent, AI_CONCEPT_CONSENT_VERSION } from "@/lib/ai-concept-handoff";

/** Human-readable "what to mock up" line: "Jersey (Two-button), Shorts, Hat".
 *  The jersey cut rides along on the jersey/shirt entry. */
export function formatProducts(productTypes?: string[] | null, jerseyStyle?: string | null): string {
  return (productTypes ?? [])
    .map((p) => (/jersey|shirt/i.test(p) && jerseyStyle ? `${p} (${jerseyStyle})` : p))
    .join(", ");
}

export type NewDesignRequest = {
  source?: string | null;
  /** Server-verified AI appearance approval, never inferred from intake text. */
  approvedConceptUrl?: string;
  /** Only set by the verified maker intake after checking the consent version. */
  whiteLabel?: boolean;
  conceptChanges?: string;
  teamName: string;
  sport?: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  vision?: string;
  colors?: string;
  notes?: string;
  inspirationImages?: string[];
  /** What the customer wants mocked up (product labels) + jersey cut. */
  productTypes?: string[];
  jerseyStyle?: string;
  /** Exact hex colors picked from the wheel. */
  colorHexes?: string[];
  /** When the customer needs the uniforms in hand. ISO date string. */
  neededBy?: string;
  /** They ticked the required delivery-delay acknowledgment on the intake. */
  delaysAck?: boolean;
  /** Approximate total piece count the client expects ("3-9", "25+", ...). */
  estimatedPieces?: string;
  /** Fee state - set by the create-request route based on returning-customer
   *  detection. Defaults to "pending_payment" if not provided. */
  feeWaivedReason?: string | null;
  feeWaivedRef?: string | null;
};

const RUSH_DAYS = 21;
export const RUSH_FEE_NOTE = "Two-week rush service is $100 for 1–49 pieces or $150 for 50+ pieces; staff must confirm the timeline. Dates inside two weeks require a manual priority review.";

/** Explicitly approved artwork only. The latest draft is never evidence of
 * approval and must not be presented as a production-approved mockup. */
export function approvedMockupImages(design: {
  approvedDesignUrls?: string[] | null;
  approvedDesignUrl?: string | null;
  proofImages?: string[] | null;
  proofReviewUrls?: string[] | null;
  supersededProofUrls?: string[] | null;
  inspirationImages?: string[] | null;
}): string[] {
  const superseded = new Set(design.supersededProofUrls ?? []);
  const inspiration = new Set(design.inspirationImages ?? []);
  const currentReview = new Set(design.proofReviewUrls ?? []);
  const selected = design.approvedDesignUrls?.length ? design.approvedDesignUrls : design.approvedDesignUrl ? [design.approvedDesignUrl] : [];
  // A server-verified AI concept is also saved as intake inspiration. Its
  // explicit selection and current review membership establish approval;
  // inspiration or historical proof membership alone never does.
  return [...new Set(selected.filter((url) => Boolean(url) && !superseded.has(url) && (!inspiration.has(url) || currentReview.has(url))))];
}

const DESIGN_DONE_STATUSES = new Set(["approved", "ordered", "cancelled"]);

/** Whether a design still needs an action FROM US on the admin dashboard: it's
 *  not archived or finished, and either it's a fresh/changes-requested request
 *  or the customer spoke last. A staff "followed up" mark (set when we reach out
 *  by text/call outside the thread) clears it - until the customer messages
 *  again AFTER that mark, which re-flags it. */
export function designNeedsAction(d: {
  status: string;
  archivedAt?: Date | null;
  followedUpAt?: Date | null;
  messages?: { from?: string; at?: string }[] | null;
  /** The last thread message alone - lets list pages avoid loading the whole
   *  `messages` array just to check who spoke last. Takes precedence when set. */
  lastMessage?: { from?: string; at?: string } | null;
}): boolean {
  if (d.archivedAt) return false;
  if (DESIGN_DONE_STATUSES.has(d.status)) return false;
  const lastMsg = d.lastMessage ?? d.messages?.[d.messages.length - 1];
  const flagged = d.status === "changes_requested" || d.status === "submitted" || lastMsg?.from === "client";
  if (!flagged) return false;
  if (d.followedUpAt) {
    const lastAt = lastMsg?.at ? new Date(lastMsg.at) : null;
    if (!lastAt || lastAt <= new Date(d.followedUpAt)) return false;
  }
  return true;
}

/** Record that staff followed up on a design (clears the "waiting on us" flag
 *  until the customer replies again). Pass null to un-mark. */
export async function markFollowedUp(id: string, at: Date | null = new Date()) {
  const { getDb } = await import("@/db");
  const { designRequests } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  await getDb().update(designRequests).set({ followedUpAt: at, updatedAt: new Date() }).where(eq(designRequests.id, id));
}

/** Returns true when the requested date falls inside the standard 3-week window. */
export function isRush(neededBy?: Date | string | null): boolean {
  if (!neededBy) return false;
  const d = typeof neededBy === "string" ? new Date(neededBy) : neededBy;
  if (isNaN(d.getTime())) return false;
  const days = (d.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  return days < RUSH_DAYS;
}

function makeRef() {
  return `DR-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

const token = () => randomUUID().replace(/-/g, "");

/** Look up a prior order (design or team-order) for this email. Used to
 *  auto-waive the design fee for returning customers - we don't want to
 *  re-charge people we know are going to buy from us. */
export async function findReturningCustomerRef(email: string): Promise<string | null> {
  if (!email) return null;
  const db = getDb();
  const e = email.trim().toLowerCase();

  // 1. Any prior design that reached approved/ordered = proven customer.
  const [prior] = await db
    .select({ reference: designRequests.reference })
    .from(designRequests)
    .where(
      and(
        sql`lower(${designRequests.contactEmail}) = ${e}`,
        or(eq(designRequests.status, "approved"), eq(designRequests.status, "ordered")),
      ),
    )
    .limit(1);
  if (prior) return prior.reference;

  // 2. Any prior team order at all = also a known customer.
  const [priorOrder] = await db
    .select({ reference: teamOrders.reference })
    .from(teamOrders)
    .where(sql`lower(${teamOrders.contactEmail}) = ${e}`)
    .limit(1);
  if (priorOrder) return priorOrder.reference;

  return null;
}

/** Find this email's active design request. Safety net for coaches who skip
 *  their design link and fill the plain /team-order form by hand - we still
 *  want their roster attached to the design's Discord thread. Returns null
 *  unless exactly ONE non-cancelled design matches: guessing between two
 *  active designs would post a roster into the wrong team's thread. */
export async function findActiveDesignByEmail(email: string) {
  if (!email) return null;
  const db = getDb();
  const e = email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(designRequests)
    .where(and(sql`lower(${designRequests.contactEmail}) = ${e}`, ne(designRequests.status, "cancelled")))
    .orderBy(desc(designRequests.createdAt))
    .limit(2);
  return rows.length === 1 ? rows[0] : null;
}

/** Client submits the intake form -> create a request, mint tokens. */
export async function createDesignRequest(input: NewDesignRequest) {
  if (input.approvedConceptUrl) {
    if (artworkReviewMode(input)) throw new Error("Artwork-only projects need a separate customer review.");
    const issue = garmentPriceIssue({ items: input.productTypes, jerseyStyle: input.jerseyStyle, sport: input.sport }, false);
    if (issue) throw new Error(issue);
  }
  const db = getDb();
  const reference = makeRef();
  const statusToken = token();
  const manageToken = token();

  const neededByDate = input.neededBy ? new Date(input.neededBy) : null;
  const rush = isRush(neededByDate);

  // Design is free (the $35 fee was retired), so every request goes straight
  // to 'submitted' and the designer pipeline kicks in immediately. `waived` is
  // kept true for callers that branch on it.
  const waived = true;

  const [row] = await db
    .insert(designRequests)
    .values({
      reference,
      status: input.approvedConceptUrl ? "approved" : input.conceptChanges ? "changes_requested" : "submitted",
      ...(input.conceptChanges ? { changeRequests: [{ at: new Date().toISOString(), generalNote: input.conceptChanges }] } : {}),
      ...(input.approvedConceptUrl ? {
        approvedAt: new Date(),
        whiteLabel: input.whiteLabel === true,
        approvedDesignUrl: input.approvedConceptUrl,
        approvedDesignUrls: [input.approvedConceptUrl],
        proofImages: [input.approvedConceptUrl],
        proofReviewUrls: [input.approvedConceptUrl],
        messages: [{ at: new Date().toISOString(), from: "client" as const, name: input.contactName,
          text: `[${AI_CONCEPT_CONSENT_VERSION}]${input.whiteLabel === undefined ? "" : " [" + BRANDING_CONSENT_VERSION + "]"} ${conceptConsent(input.whiteLabel)}\nApproved reference: ${input.approvedConceptUrl}` }],
      } : {}),
      teamName: input.teamName,
      source: input.source,
      sport: input.sport,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      vision: input.vision,
      colors: input.colors,
      notes: input.notes,
      productTypes: input.productTypes ?? [],
      jerseyStyle: input.jerseyStyle ?? null,
      colorHexes: input.colorHexes ?? [],
      inspirationImages: input.inspirationImages ?? [],
      neededBy: neededByDate && !isNaN(neededByDate.getTime()) ? neededByDate : null,
      estimatedPieces: input.estimatedPieces ?? null,
      rush,
      delaysAckAt: input.delaysAck ? new Date() : null,
      statusToken,
      manageToken,
      designFeeAmountCents: 0,
      designFeePaidAt: new Date(),
      designFeeWaivedReason: input.feeWaivedReason ?? "no_fee",
      designFeeWaivedRef: input.feeWaivedRef ?? null,
    })
    .returning();

  if (input.approvedConceptUrl) {
    const { provisionTeamOrderForApprovedDesign } = await import("@/lib/team-orders");
    // Appearance approval opens sizing only; it does not select Rush, confirm
    // specifications, record payment, or authorize printing.
    const order = await provisionTeamOrderForApprovedDesign({ ...row, rush: false });
    if (!order) throw new Error("Could not open order details for the approved concept");
    await db.update(teamOrders).set({ approvedDesignUrl: input.approvedConceptUrl, updatedAt: new Date() }).where(eq(teamOrders.id, order.id));
  }
  return { id: row.id, reference, statusToken, manageToken, rush, neededBy: row.neededBy, waived };
}

/** Convert an AI Jersey Maker lead into a design request so staff can pick up
 *  their saved designs in the editable AI studio. Seeds aiDesignState.versions
 *  from the lead's saved renders, carries over their contact, and does NOT
 *  notify the designer (this is staff continuing an existing design, not a
 *  fresh intake). Idempotent: if the lead's email already has a request, that
 *  one is returned instead of creating a duplicate. */
export async function convertLeadToDesignRequest(
  visitorId: string,
): Promise<{ ok: boolean; manageToken?: string; reference?: string; error?: string }> {
  const db = getDb();
  const [v] = await db.select().from(designLabVisitors).where(eq(designLabVisitors.id, visitorId)).limit(1);
  if (!v) return { ok: false, error: "Lead not found" };
  if (!v.email) return { ok: false, error: "This lead has no email on file yet, so it can't be converted." };

  // Already has a design request (matched by email)? Reuse it - no duplicate.
  const email = v.email.trim().toLowerCase();
  const [existing] = await db
    .select({ manageToken: designRequests.manageToken, reference: designRequests.reference })
    .from(designRequests)
    .where(sql`lower(${designRequests.contactEmail}) = ${email}`)
    .limit(1);
  if (existing?.manageToken) return { ok: true, manageToken: existing.manageToken, reference: existing.reference };

  const renders = await db
    .select()
    .from(designLabRenders)
    .where(eq(designLabRenders.visitorId, visitorId))
    .orderBy(asc(designLabRenders.createdAt));
  const versions = renders.map((r) => ({ url: r.url, note: r.note ?? "", at: (r.createdAt ?? new Date()).toISOString() }));

  const name = [v.firstName, v.lastName].map((s) => (s ?? "").trim()).filter(Boolean).join(" ") || "Design Lab Lead";
  const reference = makeRef();
  const statusToken = token();
  const manageToken = token();
  const teamName = `${name}'s Design`;
  const [row] = await db
    .insert(designRequests)
    .values({
      reference,
      status: "in_design", // staff is actively working the design
      teamName,
      contactName: name,
      contactEmail: v.email,
      contactPhone: v.phone ?? null,
      // The lead gave their phone at the lab's email gate (with the SMS consent
      // note), so carry that consent over - otherwise proof/notification texts
      // silently skip them and never reach the Texts inbox.
      smsOptInAt: v.phone ? new Date() : null,
      // Keep the lab as the origin, but carry the first-touch traffic source so
      // "AI Design Lab" also shows HOW they reached it (e.g.
      // "AI Design Lab · Instagram (ad)").
      source: v.source ? `AI Design Lab · ${v.source}` : "AI Design Lab",
      productTypes: ["Jersey / Shirt"],
      aiDesignState: { versions },
      statusToken,
      manageToken,
      designFeeAmountCents: 0,
      designFeePaidAt: new Date(),
      designFeeWaivedReason: "design_lab_lead",
    })
    .returning({ id: designRequests.id });

  // Open ONE home thread in #design-requests and save it, so every later event
  // (proof/changes/reply) nests there instead of spawning a new post each time.
  try {
    const { createDesignThread } = await import("@/lib/discord");
    const threadId = await createDesignThread({
      title: `${teamName} (${reference})`,
      description: "Continuing a Jersey Maker lead's design in the studio.",
    });
    if (threadId) await setDiscordThreadId(row.id, threadId);
  } catch (e) {
    console.error("convert: design thread create failed", e);
  }

  return { ok: true, manageToken, reference };
}

/** Save the Discord thread id of this request's forum post so follow-up
 *  events (change requests, approvals) land in the SAME thread. */
export async function setDiscordThreadId(id: string, threadId: string) {
  const db = getDb();
  await db
    .update(designRequests)
    .set({ discordThreadId: threadId, updatedAt: new Date() })
    .where(eq(designRequests.id, id));
  const { scheduleDiscordThreadSummaryRefresh } = await import("@/lib/discord-project-summary");
  scheduleDiscordThreadSummaryRefresh(threadId);
}

export async function getByStatusToken(tkn: string) {
  const db = getDb();
  const [row] = await db.select().from(designRequests).where(eq(designRequests.statusToken, tkn)).limit(1);
  return row ?? null;
}

export async function getByManageToken(tkn: string) {
  const db = getDb();
  const [row] = await db.select().from(designRequests).where(eq(designRequests.manageToken, tkn)).limit(1);
  return row ?? null;
}

export async function getById(id: string) {
  const db = getDb();
  const [row] = await db.select().from(designRequests).where(eq(designRequests.id, id)).limit(1);
  return row ?? null;
}

/** Move a quiet proof out of the working queue without deleting it. A linked
 *  funded/production order is a hard stop: money on an order always keeps it
 *  visible for staff. Discord is tagged before it is archived because Discord
 *  rejects tag edits on already archived threads. */
export async function markDesignUnresponsive(
  id: string,
  automatic?: AutomatedProofCandidate,
): Promise<{ ok: boolean; reason?: "not_found" | "funded" | "no_longer_due" }> {
  const db = getDb();
  const [request] = await db.select().from(designRequests).where(eq(designRequests.id, id)).limit(1);
  if (!request) return { ok: false, reason: "not_found" };

  const linked = await db
    .select({ status: teamOrders.status, depositPaidAt: teamOrders.depositPaidAt, invoicePaidAt: teamOrders.invoicePaidAt })
    .from(teamOrders)
    .where(eq(teamOrders.designRequestId, id));
  const funded = linked.some((order) =>
    Boolean(order.depositPaidAt || order.invoicePaidAt || ["in_production", "paid", "shipped"].includes(order.status)),
  );
  if (funded) return { ok: false, reason: "funded" };

  // Staff can still park a request explicitly. An inbox review must
  // still match the proof and conversation shown in the review queue.
  const guard = automatic
    ? await (await import("@/lib/follow-ups")).automaticProofGuard(automatic)
    : undefined;
  const now = new Date();
  const [closed] = await db
    .update(designRequests)
    .set({ archivedAt: now, archivedNote: UNRESPONSIVE_ARCHIVE_NOTE, followUpSnoozedUntil: null, updatedAt: now })
    .where(and(eq(designRequests.id, id), guard))
    .returning({ id: designRequests.id });
  if (!closed) return { ok: false, reason: "no_longer_due" };

  const [{ postDesignThreadUpdate }, { setThreadStageTag, archiveDiscordThread }] = await Promise.all([
    import("@/lib/discord"),
    import("@/lib/discord-bot"),
  ]);
  await postDesignThreadUpdate({
    threadId: request.discordThreadId,
    title: `💤 Moved to Unresponsive - ${request.teamName} (${request.reference})`,
    description: "Three scheduled proof reminders were sent with no response. The request is preserved and will automatically reopen if the customer replies, approves, or requests changes.",
    username: "Slugger Design Requests",
  });
  await setThreadStageTag(request.discordThreadId, "💤 Unresponsive");
  await archiveDiscordThread(request.discordThreadId);
  return { ok: true };
}

/** Reopen only records the automation classified as unresponsive. Other
 *  archive reasons (lost, on hold, duplicate) remain deliberate staff choices. */
export async function reactivateUnresponsiveDesignRequest(id: string): Promise<boolean> {
  const db = getDb();
  const [request] = await db
    .select({
      status: designRequests.status,
      archivedAt: designRequests.archivedAt,
      archivedNote: designRequests.archivedNote,
      discordThreadId: designRequests.discordThreadId,
    })
    .from(designRequests)
    .where(eq(designRequests.id, id))
    .limit(1);
  if (!request?.archivedAt || !isUnresponsiveArchiveNote(request.archivedNote)) return false;

  const now = new Date();
  await db
    .update(designRequests)
    .set({
      archivedAt: null,
      archivedNote: null,
      followUpsSent: 0,
      lastFollowUpAt: null,
      followUpSnoozedUntil: null,
      updatedAt: now,
    })
    .where(eq(designRequests.id, id));

  const { unarchiveDiscordThread } = await import("@/lib/discord-bot");
  await unarchiveDiscordThread(request.discordThreadId);
  const { scheduleDiscordThreadSummaryRefresh } = await import("@/lib/discord-project-summary");
  scheduleDiscordThreadSummaryRefresh(request.discordThreadId);
  return true;
}

type ProofSnapshot = typeof designRequests.$inferSelect;

export function customerProofs(request: ProofSnapshot) {
  const retired = new Set(request.supersededProofUrls ?? []);
  const images = request.proofImages ?? [];
  const active = request.proofReviewUrls?.length ? request.proofReviewUrls : images;
  const current = [...new Set(active.filter(url => !!url && !retired.has(url)))];
  const history = [...new Set([...images, ...retired])].filter(url => !current.includes(url));
  return { current, history };
}

// Labels describe artwork, they never authorize retiring a different file.
export function nextProofReviewUrls(input: {
  previousReview: string[];
  incoming: string[];
  labels: Record<string, string>;
}) {
  return { reviewUrls: [...new Set([...input.previousReview, ...input.incoming])], supersededUrls: [] as string[] };
}

function approvedUrlsOf(snapshot: ProofSnapshot) {
  return snapshot.approvedDesignUrls?.length ? snapshot.approvedDesignUrls
    : snapshot.approvedDesignUrl ? [snapshot.approvedDesignUrl] : [];
}

// Existing roster rows carry labels, not picture IDs. Renaming a proof or
// removing an earlier duplicate must never transfer a player's order to a
// different image. Check only the affected labels, so additions still work.
function unchangedRosterAssignments(
  request: ProofSnapshot, urls: string[], labels = request.proofLabels,
) {
  const previous = approvedDesignOptions(approvedUrlsOf(request), request.proofLabels);
  const next = approvedDesignOptions(urls, labels);
  const changed = previous.filter(({ image, label }) =>
    !next.some(candidate => candidate.image === image && candidate.label === label));
  if (!changed.length) return undefined;
  return sql`not exists (
    select 1 from team_order_roster r join team_orders o on o.id = r.team_order_id
    where o.design_request_id = ${request.id} and o.archived_at is null
    and (r.design in (${sql.join(changed.map(({label}) => sql`${label}`), sql`, `)})
      or (nullif(trim(r.design), '') is null and ${previous[0]?.image !== next[0]?.image}))
  )`;
}

// Customer review closes at submission. Staff can still reconcile artwork
// before funding. The only artwork write after funding fills a missing final.
function allowedOrders(mode: "customer" | "staff" | "firstFinal") {
  const open = mode === "customer" ? sql`status in ('draft','collecting')`
    : sql`status in ('draft','collecting','submitted','quoted')`;
  const missing = mode === "firstFinal"
    ? sql`or (status not in ('cancelled','shipped') and nullif(trim(approved_design_url), '') is null)`
    : sql``;
  return sql`((${open} and deposit_paid_at is null and invoice_paid_at is null) ${missing})`;
}

function unchangedReview(snapshot: ProofSnapshot, mode: "customer" | "staff" | "firstFinal" | "sku" = "customer") {
  return and(
    eq(designRequests.status, snapshot.status),
    mode === "customer" ? ne(designRequests.status, "ordered") : undefined,
    sql`${designRequests.status} <> 'cancelled' and ${designRequests.archivedAt} is null`,
    sql`${designRequests.proofLabels} is not distinct from ${snapshot.proofLabels && JSON.stringify(snapshot.proofLabels)}::jsonb`,
    sql`${designRequests.designSkus} is not distinct from ${snapshot.designSkus && JSON.stringify(snapshot.designSkus)}::jsonb`,
    sql`${designRequests.proofImages} is not distinct from ${snapshot.proofImages && JSON.stringify(snapshot.proofImages)}::jsonb`,
    sql`${designRequests.proofReviewUrls} is not distinct from ${snapshot.proofReviewUrls && JSON.stringify(snapshot.proofReviewUrls)}::jsonb`,
    sql`${designRequests.supersededProofUrls} is not distinct from ${snapshot.supersededProofUrls && JSON.stringify(snapshot.supersededProofUrls)}::jsonb`,
    sql`${designRequests.approvedDesignUrls} is not distinct from ${snapshot.approvedDesignUrls && JSON.stringify(snapshot.approvedDesignUrls)}::jsonb`,
    sql`${designRequests.approvedDesignUrl} is not distinct from ${snapshot.approvedDesignUrl}`,
    mode === "sku" ? undefined : sql`not exists (
      select 1 from team_orders where design_request_id = ${snapshot.id}
        and archived_at is null and not ${allowedOrders(mode)})`,
  );
}

type ApprovalBranding = {
  whiteLabel: boolean;
  order: Pick<typeof teamOrders.$inferSelect, "id" | "whiteLabel"> | null;
};

// Recheck the exact linked order under a row lock. A stale review must not
// change the price of an issued invoice or opt a second order into the fee.
function currentBranding(request: ProofSnapshot, choice: ApprovalBranding) {
  const order = choice.order;
  const expected = order ? sql`count(*) = 1 and bool_and(
      id = ${order.id}::uuid and white_label is not distinct from ${order.whiteLabel}
      and ${allowedOrders("customer")}
      and (white_label = ${choice.whiteLabel} or
        (invoice_url is null and full_invoice_url is null and balance_invoice_url is null and quoted_total_cents is null))
    )` : sql`count(*) = 0`;
  return and(
    sql`${designRequests.whiteLabel} is not distinct from ${request.whiteLabel}`,
    sql`${designRequests.productTypes} is not distinct from ${request.productTypes && JSON.stringify(request.productTypes)}::jsonb`,
    sql`(select ${expected} from (
      select id, status, white_label, deposit_paid_at, invoice_paid_at,
             invoice_url, full_invoice_url, balance_invoice_url, quoted_total_cents
      from team_orders where design_request_id = ${request.id} and archived_at is null
      order by id for update
    ) locked_orders)`,
  );
}

// Append at write time so a reply and approval cannot erase each other.
function appendMessage(message: DesignMessage) {
  return sql`coalesce(${designRequests.messages}, '[]'::jsonb) || ${JSON.stringify([message])}::jsonb`;
}

// Keep the status link and the order's primary artwork consistent in a single
// statement. A failed or stale approval never changes a linked order.
async function saveApproval(
  request: ProofSnapshot, urls: string[], staff?: {
    labels: Record<string, string>; skus: Record<string, string>; attach?: string; ordered?: boolean;
  },
  branding?: ApprovalBranding,
) {
  const db = getDb();
  const now = new Date();
  const primary = urls[0] ?? null;
  const mode = !staff ? "customer" : primary && !approvedUrlsOf(request).length && !request.approvedDesignUrl
    ? "firstFinal" : "staff";
  const saved = db.$with("saved_artwork").as(db.update(designRequests)
    .set({
      status: staff && (request.status === "ordered" || staff.ordered)
        ? "ordered" : primary ? "approved" : "proof_sent",
      approvedAt: primary ? request.approvedAt ?? now : null,
      approvedDesignUrl: primary, approvedDesignUrls: urls,
      ...(branding ? {
        whiteLabel: branding.whiteLabel,
        messages: appendMessage({
          at: now.toISOString(), from: "client", name: request.contactName,
          text: `[${BRANDING_CONSENT_VERSION}] ${brandingConsent(branding.whiteLabel)}\nApproved proofs: ${urls.filter(url => !approvedUrlsOf(request).includes(url)).join(", ")}`,
        }),
      } : {}),
      ...(staff?.attach ? {
        proofImages: [...(request.proofImages ?? []), staff.attach],
        proofReviewUrls: [...customerProofs(request).current, staff.attach],
      } : {}),
      proofLabels: staff?.labels, designSkus: staff?.skus, updatedAt: now,
    })
    .where(and(eq(designRequests.id, request.id), unchangedReview(request, mode),
      sql`${designRequests.jerseyStyle} is not distinct from ${request.jerseyStyle}`,
      sql`${designRequests.source} is not distinct from ${request.source}`,
      artworkReviewMode(request) ? sql`${designRequests.productTypes} is not distinct from ${JSON.stringify(request.productTypes)}::jsonb and not exists (
        select 1 from team_orders where design_request_id = ${request.id} and archived_at is null
      )` : undefined,
      branding ? currentBranding(request, branding) : undefined,
      unchangedRosterAssignments(request, urls, staff?.labels)))
    .returning({ id: designRequests.id }));
  const synced = db.$with("synced_artwork").as(db.update(teamOrders)
    .set({ approvedDesignUrl: primary, updatedAt: now, whiteLabel: branding?.whiteLabel })
    .where(and(eq(teamOrders.designRequestId, request.id),
      sql`exists (select 1 from saved_artwork) and archived_at is null
          and ${allowedOrders(mode)}`))
    .returning({ id: teamOrders.id }));
  const [result] = await db.with(saved, synced).select().from(saved);
  return Boolean(result);
}

export async function saveDesignMetadata(
  request: ProofSnapshot, proofLabels: Record<string, string>, designSkus: Record<string, string>,
) {
  const [saved] = await getDb().update(designRequests)
    .set({ proofLabels, designSkus, updatedAt: new Date() })
    .where(and(eq(designRequests.id, request.id),
      unchangedReview(request, JSON.stringify(request.proofLabels ?? {}) === JSON.stringify(proofLabels) ? "sku" : "staff"),
      unchangedRosterAssignments(request, approvedUrlsOf(request), proofLabels)))
    .returning({ id: designRequests.id });
  return Boolean(saved);
}

// Retiring the last optional proof ends review without forcing the customer
// to approve an unwanted design or losing the original order.
function completedReview(request: ProofSnapshot, review: string[]) {
  const approved = approvedUrlsOf(request);
  return request.status === "proof_sent" && approved.length && review.every(url => approved.includes(url))
    ? { status: "approved" as const } : {};
}

export async function setProofAvailability(request: ProofSnapshot, url: string, available: boolean) {
  const { current, history } = customerProofs(request);
  if (request.archivedAt || request.status === "cancelled"
    || request.approvedDesignUrl === url || request.approvedDesignUrls?.includes(url)
    || !(available ? history : current).includes(url)) return null;
  const review = available ? [...current, url] : current.filter(u => u !== url);
  if (!review.length) return null;
  const retired = available ? history.filter(u => u !== url) : [...history, url];
  const [saved] = await getDb().update(designRequests).set({
    proofReviewUrls: review, supersededProofUrls: retired, ...completedReview(request, review), updatedAt: new Date(),
  }).where(and(eq(designRequests.id, request.id), unchangedReview(request, "staff")))
    .returning({ current: designRequests.proofReviewUrls });
  return saved ?? null;
}

/**
 * Designer uploads proof image(s); auto-bumps status to proof_sent.
 *
 * Adding a different product (jersey, practice shirt, hat, etc.) must not
 * quietly make the team's other current proofs unapprovable. That is the
 * normal path, so new proofs append to the active review set by default. A
 * designer explicitly opts into replacement when a new proof supersedes the
 * entire current review batch. */
export async function addProofImages(
  id: string,
  urls: string[],
  labels?: Record<string, string>,
  options: { replaceCurrentReview?: boolean; onSavedAt?: (at: Date) => void; studioProof?: import("./slugger-proof").StudioProof | null } = {},
) {
  const db = getDb();
  const [existing] = await db.select().from(designRequests).where(eq(designRequests.id, id)).limit(1);
  if (!existing) return null;
  if (existing.archivedAt && isUnresponsiveArchiveNote(existing.archivedNote)) {
    await reactivateUnresponsiveDesignRequest(id);
  }
  const incoming = [...new Set(urls.filter(Boolean))];
  const studioProof = options.studioProof;
  if (studioProof && (incoming.length !== 1 || existing.proofImages?.includes(incoming[0]) ||
      !existing.aiDesignState?.versions.some(v => v.url === studioProof.sourceUrl))) return null;
  const merged = [...new Set([...(existing.proofImages ?? []), ...incoming])];
  const { current: previousReview, history } = customerProofs(existing);
  const existingApproved = approvedUrlsOf(existing);
  if (incoming.some(url => history.includes(url)) || (options.replaceCurrentReview && existingApproved.length)) return null;
  // Older approved proof records predate proofReviewUrls. Keep them active
  // whenever a new product proof is added, rather than treating them as an
  // obsolete version solely because they were uploaded earlier.
  const activeBeforeUpload = [...new Set([...previousReview, ...existingApproved])];
  const mergedLabels = { ...(existing.proofLabels ?? {}) };
  for (const [url, label] of Object.entries(labels ?? {})) {
    if (incoming.includes(url) && !existingApproved.includes(url) && typeof label === "string" && label.trim()) mergedLabels[url] = label.trim().slice(0, 60);
  }
  const { reviewUrls, supersededUrls } = options.replaceCurrentReview
    ? {
        reviewUrls: incoming,
        supersededUrls: activeBeforeUpload.filter((url) => !incoming.includes(url)),
      }
    : nextProofReviewUrls({
        previousReview: activeBeforeUpload,
        incoming,
        labels: mergedLabels,
      });
  const supersededProofUrls = [...new Set([
    ...history,
    ...supersededUrls,
    ...activeBeforeUpload.filter((url) => !reviewUrls.includes(url)),
  ])].filter((url) => !reviewUrls.includes(url));
  const approvedDesignUrls = options.replaceCurrentReview
    ? []
    : existingApproved.filter((url) => !supersededProofUrls.includes(url));
  const approvedDesignUrl = approvedDesignUrls[0] ?? null;
  const now = new Date();
  const [updated] = await db
    .update(designRequests)
    .set({
      proofImages: merged,
      // Keep the swatches that were actually sent with each immutable proof.
      // Merge inside the same write so concurrent generations stay intact.
      ...(studioProof ? { aiDesignState: sql`jsonb_set(
        ${designRequests.aiDesignState}, '{sentProofs}',
        coalesce(${designRequests.aiDesignState}->'sentProofs', '{}'::jsonb)
        || ${JSON.stringify({ [incoming[0]]: studioProof })}::jsonb
      )` } : {}),
      proofReviewUrls: reviewUrls,
      supersededProofUrls,
      proofLabels: mergedLabels,
      approvedDesignUrl,
      approvedDesignUrls,
      ...(options.replaceCurrentReview ? { approvedAt: null } : {}),
      status: "proof_sent",
      proofSentAt: now,
      followUpsSent: 0,
      lastFollowUpAt: null,
      followUpSnoozedUntil: null,
      updatedAt: now,
    })
    .where(and(eq(designRequests.id, id), unchangedReview(existing))).returning({ id: designRequests.id });
  if (!updated) return null;
  options.onSavedAt?.(now);
  // Uploading an unapproved option does not change the order artwork.
  return merged;
}

/** Remove a single unapproved proof image and its label. */
export async function removeProofImage(id: string, url: string) {
  const db = getDb();
  const [existing] = await db.select().from(designRequests).where(eq(designRequests.id, id)).limit(1);
  if (!existing) return null;
  if (existing.approvedDesignUrl === url || existing.approvedDesignUrls?.includes(url)) return null;
  const { current, history } = customerProofs(existing);
  if (![...current, ...history].includes(url)) return null;
  const proofImages = (existing.proofImages ?? []).filter((u) => u !== url);
  const proofReviewUrls = current.filter(u => u !== url);
  const supersededProofUrls = history.filter(u => u !== url);
  const proofLabels = { ...(existing.proofLabels ?? {}) };
  delete proofLabels[url];
  const [saved] = await db.update(designRequests)
    .set({ proofImages, proofReviewUrls, supersededProofUrls, proofLabels, ...completedReview(existing, proofReviewUrls), updatedAt: new Date() })
    .where(and(eq(designRequests.id, id), unchangedReview(existing, "staff"))).returning({ id: designRequests.id });
  if (!saved) return null;
  return proofImages;
}

/** Client approves one OR MORE proofs (e.g. a jersey + hat + pants set, or
 *  several practice jerseys). The first stays in approvedDesignUrl for older
 *  single-URL surfaces; all of them go in approvedDesignUrls. */
export async function approveDesign(
  id: string, approvedUrls?: string | string[], snapshot?: typeof designRequests.$inferSelect,
  branding?: ApprovalBranding,
) {
  const requested = (Array.isArray(approvedUrls) ? approvedUrls : approvedUrls ? [approvedUrls] : []).filter(Boolean);
  const existing = snapshot ?? (await getDb().select().from(designRequests).where(eq(designRequests.id, id)).limit(1))[0];
  if (!existing || existing.id !== id || !requested.length) return null;
  const issue = garmentPriceIssue({ items: existing.productTypes, jerseyStyle: existing.jerseyStyle, sport: existing.sport }, false);
  const reviewMode = artworkReviewMode(existing);
  if (issue && !reviewMode) throw new Error(issue);
  if (reviewMode && (existing.archivedAt || !validArtworkSelection(reviewMode,
    [...new Set([...approvedUrlsOf(existing), ...requested])], existing.proofLabels))) return null;
  const { current } = customerProofs(existing);
  if (requested.some(url => !current.includes(url))) return null;
  await reactivateUnresponsiveDesignRequest(id);
  const urls = [...new Set([...approvedUrlsOf(existing), ...requested])];
  return await saveApproval(existing, urls, undefined, branding) ? urls : null;
}

/** Staff use the same approval order as the customer. Only explicit removal
 * changes existing approvals. Previously retired proofs must be restored first. */
export async function toggleApprovedDesign(
  request: ProofSnapshot, url: string, approved: boolean, label: string,
  options: { attach?: boolean; ordered?: boolean } = {},
) {
  const current = approvedUrlsOf(request);
  const proofs = customerProofs(request);
  if (options.attach) {
    if (!approved || proofs.current.includes(url) || proofs.history.includes(url) || current.includes(url)) return null;
  } else if (approved ? !proofs.current.includes(url) || current.includes(url) : !current.includes(url)) return null;
  const urls = approved ? [...current, url] : current.filter(item => item !== url);
  const proofLabels = { ...(request.proofLabels ?? {}) };
  const designSkus = { ...(request.designSkus ?? {}) };
  if (approved) {
    if (label) proofLabels[url] = label;
    if (!designSkus[url]) {
      const nums = Object.values(designSkus).map(s => parseInt(String(s).split("-").pop() || "0", 10)).filter(Number.isFinite);
      const next = Math.max(0, ...nums) + 1;
      designSkus[url] = `${request.reference}-${String(next).padStart(2, "0")}`;
    }
  }
  if (!await saveApproval(request, urls, {
    labels: proofLabels, skus: designSkus, attach: options.attach ? url : undefined, ordered: options.ordered,
  })) return null;
  return { urls, sku: designSkus[url] };
}

/** Max free revision rounds a client gets before the Request Changes
 *  button locks. Cap exists to keep designs from spiraling. */
export { MAX_REVISIONS } from "@/lib/design-revision-limits";

export type Annotation = { n: number; x: number; y: number; note: string };
export type ChangeRequestEntry = {
  at: string;
  proofImageUrl?: string;
  generalNote?: string;
  annotations?: Annotation[];
};

/** Client requests changes; loops back to designer.
 *  Stores a structured entry (annotations + general note) in changeRequests
 *  history, increments the revision counter, and flips status. Refuses if cap
 *  is already reached or the current design/linked order is locked. */
export async function requestChanges(
  id: string,
  payload: { generalNote?: string; proofImageUrl?: string; annotations?: Annotation[] } = {},
): Promise<
  | { ok: true; used: number; max: number }
  | { ok: false; reason: "max_reached"; used: number; max: number }
  | { ok: false; reason: "locked"; message: string; used: number; max: number }
> {
  const db = getDb();
  const [existing] = await db.select().from(designRequests).where(eq(designRequests.id, id)).limit(1);
  if (!existing) return { ok: false, reason: "max_reached", used: 0, max: MAX_REVISIONS };

  const max = getDesignRevisionLimit(existing.maxRevisions);
  const used = existing.revisionsUsed ?? 0;
  const linkedOrders = await db
    .select({ status: teamOrders.status, depositPaidAt: teamOrders.depositPaidAt, invoicePaidAt: teamOrders.invoicePaidAt })
    .from(teamOrders)
    .where(eq(teamOrders.designRequestId, id));
  const lockMessage = getDesignRevisionLockMessage(existing, linkedOrders);
  if (lockMessage) return { ok: false, reason: "locked", message: lockMessage, used, max };
  if (used >= max) {
    return { ok: false, reason: "max_reached", used, max };
  }

  await reactivateUnresponsiveDesignRequest(id);

  const now = new Date();
  const entry: ChangeRequestEntry = {
    at: now.toISOString(),
    proofImageUrl: payload.proofImageUrl,
    generalNote: payload.generalNote,
    annotations: payload.annotations?.length ? payload.annotations : undefined,
  };

  await db
    .update(designRequests)
    .set({
      status: "changes_requested",
      revisionsUsed: used + 1,
      changeRequests: [...(existing.changeRequests ?? []), entry],
      updatedAt: now,
    })
    .where(eq(designRequests.id, id));

  return { ok: true, used: used + 1, max };
}

export type DesignMessage = { at: string; from: "designer" | "client"; text: string; name?: string; attachments?: string[] };

/** Append a message to the designer <-> client Q&A thread. Returns the full
 *  updated thread. Messages don't burn a revision. `name` personalizes
 *  designer-side messages ("Gary · Slugger Athletics"). */
export async function addDesignMessage(
  id: string,
  from: DesignMessage["from"],
  text: string,
  name?: string,
  attachments?: string[],
): Promise<DesignMessage[] | null> {
  const db = getDb();
  if (from === "client") await reactivateUnresponsiveDesignRequest(id);

  const now = new Date();
  const messages = appendMessage({ at: now.toISOString(), from, text, name, attachments });
  const [saved] = await db.update(designRequests).set({ messages, updatedAt: now })
    .where(eq(designRequests.id, id)).returning({ messages: designRequests.messages });
  return saved?.messages ?? null;
}

/** Called after a team order is submitted against this design. */
export async function markOrdered(id: string) {
  const db = getDb();
  const now = new Date();
  await db
    .update(designRequests)
    .set({ status: "ordered", orderedAt: now, updatedAt: now })
    .where(eq(designRequests.id, id));
}

// Automated proof follow-ups. A design qualifies when a proof was sent, the
// client has gone quiet (no approval, no change request, no message since the
// proof), and we haven't exhausted the reminder cap.

import { eq, ne, and, isNull, isNotNull, lt, gt, notInArray, sql } from "drizzle-orm";
import { teamInvoiceDestination } from "@/lib/team-invoice-destination";
import { getDb } from "@/db";
import { designRequests, teamOrders, designLabVisitors, smsMessages, orders } from "@/db/schema";
import { toE164 } from "@/lib/sms";
import { protectedProofIds } from "@/lib/proof-contact";
import { paused } from "@/lib/customer-crm";
import {
  MAX_PROOF_FOLLOW_UPS,
  proofFollowUpState,
} from "@/lib/proof-follow-up-policy";

// Three deliberate proof follow-ups: day 2, day 5, and day 10. Four quiet days
// after the final nudge, the request needs an inbox check (day 14 overall).
export const MAX_FOLLOW_UPS = MAX_PROOF_FOLLOW_UPS;
const STALE_AFTER_DAYS = 60; // too old to auto-nudge; needs a human

const DAY_MS = 24 * 60 * 60 * 1000;

export type FollowUpCandidate = {
  id: string;
  reference: string;
  teamName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  smsOptInAt: Date | null;
  statusToken: string | null;
  discordThreadId: string | null;
  followUpsSent: number;
  proofSentAt: Date;
  neededBy: Date | null;
};

async function fundedDesignRequestIds(): Promise<Set<string>> {
  const rows = await getDb()
    .select({
      designRequestId: teamOrders.designRequestId,
      status: teamOrders.status,
      depositPaidAt: teamOrders.depositPaidAt,
      invoicePaidAt: teamOrders.invoicePaidAt,
    })
    .from(teamOrders)
    .where(isNotNull(teamOrders.designRequestId));
  return new Set(
    rows
      .filter((order) =>
        Boolean(order.depositPaidAt || order.invoicePaidAt || ["in_production", "paid", "shipped"].includes(order.status)),
      )
      .map((order) => order.designRequestId!)
  );
}

// Keep the exact proof and conversation that passed policy. A newer staff
// message also restarts the quiet period, even if the round hasn't changed.
export type AutomatedProofCandidate = FollowUpCandidate & {
  lastMessage: NonNullable<typeof designRequests.$inferSelect.messages>[number] | null;
  lastFollowUpAt: Date | null;
};

async function withoutOutsideReplies(rows: AutomatedProofCandidate[]) {
  if (!rows.length) return [];
  try {
    const protectedIds = await protectedProofIds(rows);
    return rows.filter(row => !protectedIds.has(row.id));
  } catch {
    // Skip proof automation on uncertainty, without blocking the invoice job.
    console.error("Proof contact lookup failed. Skipping automatic proof actions.");
    return [];
  }
}

async function findAutomaticProofCandidates(kind: "reminder" | "closeout", now: Date) {
  const rows = await getDb().select().from(designRequests).where(eq(designRequests.status, "proof_sent"));
  const funded = await fundedDesignRequestIds();
  const due: AutomatedProofCandidate[] = [];
  for (const r of rows) {
    if (r.archivedAt || funded.has(r.id) || !r.proofSentAt || !r.contactEmail || !r.statusToken) continue;
    if (kind === "reminder" && now.getTime() - r.proofSentAt.getTime() > STALE_AFTER_DAYS * DAY_MS) continue;
    const lastMessage = r.messages?.at(-1) ?? null;
    const state = proofFollowUpState({
      ...r,
      lastMessageAt: lastMessage?.at,
      lastMessageFrom: lastMessage?.from,
    }, now);
    if (kind === "closeout" ? state !== "closeout_due" : state !== "due" && state !== "final_due") continue;
    due.push({
      id: r.id,
      reference: r.reference,
      teamName: r.teamName,
      contactName: r.contactName,
      contactEmail: r.contactEmail,
      contactPhone: r.contactPhone,
      smsOptInAt: r.smsOptInAt,
      statusToken: r.statusToken,
      discordThreadId: r.discordThreadId,
      followUpsSent: r.followUpsSent ?? 0,
      proofSentAt: r.proofSentAt,
      neededBy: r.neededBy,
      lastMessage,
      lastFollowUpAt: r.lastFollowUpAt,
    });
  }
  return withoutOutsideReplies(due);
}

export function findProofFollowUpCandidates(now = new Date()) {
  return findAutomaticProofCandidates("reminder", now);
}

export function findProofCloseoutCandidates(now = new Date()) {
  return findAutomaticProofCandidates("closeout", now);
}

// Other customers may have taken time to process. Re-read outside contacts
// immediately before the claim or archive, and compare the proof snapshot
// inside the actual write. A stale candidate cannot claim a round or close.
export async function automaticProofGuard(c: AutomatedProofCandidate) {
  if (!(await withoutOutsideReplies([c])).length) return sql`false`;
  return sql`id=${c.id} AND status='proof_sent' AND archived_at IS NULL
    AND follow_ups_sent=${c.followUpsSent} AND status_token=${c.statusToken}
    AND contact_email=${c.contactEmail} AND contact_phone IS NOT DISTINCT FROM ${c.contactPhone}
    AND date_trunc('milliseconds',sms_opt_in_at) IS NOT DISTINCT FROM ${c.smsOptInAt?.toISOString() ?? null}::timestamptz
    AND date_trunc('milliseconds',proof_sent_at)=${c.proofSentAt.toISOString()}::timestamptz
    AND date_trunc('milliseconds',last_follow_up_at) IS NOT DISTINCT FROM ${c.lastFollowUpAt?.toISOString() ?? null}::timestamptz
    AND (messages -> -1) IS NOT DISTINCT FROM ${c.lastMessage ? JSON.stringify(c.lastMessage) : null}::jsonb
    AND (follow_up_snoozed_until IS NULL OR follow_up_snoozed_until<=now())
    AND NOT ${paused(c.contactEmail.trim().toLowerCase())}
    AND NOT EXISTS(SELECT 1 FROM team_orders WHERE design_request_id=${c.id} AND
      (deposit_paid_at IS NOT NULL OR invoice_paid_at IS NOT NULL OR status IN ('paid','in_production','shipped')))`;
}

/* ------------------------------------------------------------------ */
/* Unpaid invoice reminders (team orders)                              */
/* ------------------------------------------------------------------ */

export const MAX_INVOICE_REMINDERS = 2;
const INVOICE_FIRST_AFTER_DAYS = 3;
const INVOICE_NEXT_AFTER_DAYS = 4;

export type InvoiceReminderCandidate = {
  id: string;
  reference: string;
  teamName: string;
  contactEmail: string;
  stage: "deposit" | "full" | "balance";
  contactPhone: string | null;
  smsOptInAt: Date | null;
  payUrl: string;
  dueCents: number;
  remindersSent: number;
};

/** Team orders with an outstanding deposit or balance invoice that's gone
 *  quiet. Archived orders are skipped - they're deliberately parked. */
export async function findInvoiceReminderCandidates(now = new Date()): Promise<InvoiceReminderCandidate[]> {
  const db = getDb();
  const rows = await db.select().from(teamOrders);

  const due: InvoiceReminderCandidate[] = [];
  for (const o of rows) {
    if (o.archivedAt || o.invoicePaidAt || o.status==="cancelled" || o.status==="shipped") continue;
    const sent = o.invoiceRemindersSent ?? 0;
    if (sent < 0 || sent >= MAX_INVOICE_REMINDERS) continue;

    // Which invoice is outstanding?
    let stage: "deposit" | "full" | "balance" | null = null;
    let payUrl: string | null = null;
    if (o.balanceInvoiceUrl && o.depositPaidAt) {
      stage = "balance";
      payUrl = o.balanceInvoiceUrl;
    } else if (o.invoiceUrl && !o.depositPaidAt) {
      stage = o.rushShipping ? "full" : "deposit";
      payUrl = o.invoiceUrl;
    }
    if (!stage || !payUrl || !o.contactEmail) continue;

    const total = o.quotedTotalCents ?? 0;
    const deposit = o.depositCents ?? Math.round(total / 2);
    const dueGoods = stage === "full" ? total : stage === "deposit" ? deposit : total - deposit;
    if (dueGoods <= 0) continue;
    const dueCents = dueGoods + (o.taxExempt || teamInvoiceDestination(o).location === "outside" ? 0 : Math.round(dueGoods * 0.07)) + (stage==="balance" ? o.shippingChargedCents ?? 0 : 0);

    const since = o.lastInvoiceReminderAt ?? o.updatedAt;
    const waitDays = sent === 0 ? INVOICE_FIRST_AFTER_DAYS : INVOICE_NEXT_AFTER_DAYS;
    if (!since || now.getTime() - since.getTime() < waitDays * DAY_MS) continue;

    due.push({
      id: o.id,
      reference: o.reference,
      teamName: o.teamName,
      contactEmail: o.contactEmail,
      stage,
      contactPhone: o.contactPhone,
      smsOptInAt: o.smsOptInAt,
      payUrl,
      dueCents,
      remindersSent: sent,
    });
  }
  return due;
}

export async function recordInvoiceReminder(id: string, now = new Date()) {
  const db = getDb();
  const [row] = await db
    .select({ sent: teamOrders.invoiceRemindersSent })
    .from(teamOrders)
    .where(eq(teamOrders.id, id))
    .limit(1);
  await db
    .update(teamOrders)
    .set({ invoiceRemindersSent: (row?.sent ?? 0) + 1, lastInvoiceReminderAt: now })
    .where(eq(teamOrders.id, id));
}

/* ------------------------------------------------------------------ */
/* Designer SLA: no first proof sent within 24h                        */
/* ------------------------------------------------------------------ */

const DESIGN_SLA_HOURS = 24;
const REMIND_EVERY_HOURS = 20; // don't re-ping more often than this

export type StaleDesign = {
  id: string;
  reference: string;
  teamName: string;
  discordThreadId: string | null;
  neededBy: Date | null;
  waitingHours: number;
};

/** Designs sitting with no first proof sent past the SLA - ping the designer. */
export async function findStaleDesigns(now = new Date()): Promise<StaleDesign[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(designRequests)
    .where(eq(designRequests.status, "submitted")); // ready-to-design queue

  const inDesign = await db.select().from(designRequests).where(eq(designRequests.status, "in_design"));

  const due: StaleDesign[] = [];
  for (const r of [...rows, ...inDesign]) {
    if (r.archivedAt || r.proofSentAt) continue;
    // Clock starts when it entered the design queue (fee paid or waived).
    const start = r.designFeePaidAt ?? r.createdAt;
    const waitingHours = (now.getTime() - start.getTime()) / (1000 * 60 * 60);
    if (waitingHours < DESIGN_SLA_HOURS) continue;
    if (r.designerRemindedAt && (now.getTime() - r.designerRemindedAt.getTime()) / (1000 * 60 * 60) < REMIND_EVERY_HOURS) {
      continue;
    }
    due.push({
      id: r.id,
      reference: r.reference,
      teamName: r.teamName,
      discordThreadId: r.discordThreadId,
      neededBy: r.neededBy,
      waitingHours: Math.round(waitingHours),
    });
  }
  return due;
}

export async function recordDesignerReminder(id: string, now = new Date()) {
  const db = getDb();
  await db.update(designRequests).set({ designerRemindedAt: now }).where(eq(designRequests.id, id));
}

export async function recordFollowUp(id: string, now = new Date(), completedRound?: number) {
  const db = getDb();
  const [row] = await db
    .select({ followUpsSent: designRequests.followUpsSent })
    .from(designRequests)
    .where(eq(designRequests.id, id))
    .limit(1);
  await db
    .update(designRequests)
    .set({
      followUpsSent: Math.max((row?.followUpsSent ?? 0) + 1, completedRound ?? 0),
      lastFollowUpAt: now,
      followUpSnoozedUntil: null,
    })
    .where(eq(designRequests.id, id));
}

/* ── AI Jersey Maker lead follow-ups ────────────────────────────────
 * Someone used the AI design tool, gave a phone to unlock their design, but
 * never ordered. A gentle 2-step "can we help?" text (day ~1, then day ~4 if
 * they never replied). Skips leads who already became a real design request. */
export const MAX_AI_LEAD_FOLLOW_UPS = 3;
const AI_FIRST_AFTER_HOURS = 20;
const AI_NEXT_AFTER_DAYS = 3; // round 2: a few days after round 1
const AI_THIRD_AFTER_DAYS = 14; // round 3: two weeks after round 2, spaced out
const AI_STALE_AFTER_DAYS = 45; // older than this: the seasonal track takes over

export type AiLeadCandidate = {
  id: string;
  firstName: string | null;
  phone: string;
  round: number; // 1, 2, or 3
};

export async function findAiLeadFollowUpCandidates(now = new Date()): Promise<AiLeadCandidate[]> {
  const db = getDb();
  const visitors = await db.select().from(designLabVisitors);
  // Emails that already turned into a real design request = converted, skip.
  const drRows = await db.select({ email: designRequests.contactEmail }).from(designRequests);
  const converted = new Set(drRows.map((r) => (r.email ?? "").trim().toLowerCase()).filter(Boolean));

  const out: AiLeadCandidate[] = [];
  for (const v of visitors) {
    if (v.paidAt) continue; // already paid/converted in the lab
    if ((v.generations ?? 0) < 1) continue; // never actually designed
    const phone = toE164(v.phone);
    if (!phone) continue;
    if ((v.smsFollowUpsSent ?? 0) >= MAX_AI_LEAD_FOLLOW_UPS) continue;
    if (v.email && converted.has(v.email.trim().toLowerCase())) continue;
    const ageDays = (now.getTime() - +v.createdAt) / DAY_MS;
    if (ageDays > AI_STALE_AFTER_DAYS) continue;

    const sent = v.smsFollowUpsSent ?? 0;
    if (sent === 0) {
      if (now.getTime() - +v.createdAt < AI_FIRST_AFTER_HOURS * 60 * 60 * 1000) continue;
      out.push({ id: v.id, firstName: v.firstName, phone, round: 1 });
    } else {
      // Rounds 2 & 3: space them out (3 days, then 14), and skip if they've
      // replied since the last one (a human is now handling that conversation).
      const waitDays = sent === 1 ? AI_NEXT_AFTER_DAYS : AI_THIRD_AFTER_DAYS;
      if (!v.lastFollowUpAt || now.getTime() - +v.lastFollowUpAt < waitDays * DAY_MS) continue;
      const msgs = await db.select({ direction: smsMessages.direction, createdAt: smsMessages.createdAt }).from(smsMessages).where(eq(smsMessages.phone, phone));
      const repliedSince = msgs.some((m) => m.direction === "in" && +m.createdAt > +v.lastFollowUpAt!);
      if (repliedSince) continue;
      out.push({ id: v.id, firstName: v.firstName, phone, round: sent + 1 });
    }
  }
  return out;
}

/* ── Post-delivery review requests ──────────────────────────────────
 * A few days after a team order ships (enough time to arrive and be worn),
 * text the coach a friendly "how'd it turn out? mind leaving a review?" with
 * our review link. Once per order, and only if REVIEW_URL is configured. */
// The review ask waits until the package is actually Delivered (live carrier
// status). We start looking 2 days out (nothing arrives faster), stop cold-
// asking after 30 days, and if tracking never reports Delivered we send anyway
// at the fallback age so a missed scan doesn't cost us the review.
const REVIEW_AFTER_DAYS = 2;
const REVIEW_MAX_DAYS = 30;

export type ReviewCandidate = {
  id: string;
  reference: string;
  teamName: string;
  contactName: string;
  phone: string;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
};

export async function findReviewRequestCandidates(now = new Date()): Promise<ReviewCandidate[]> {
  if (!process.env.REVIEW_URL) return [];
  const db = getDb();
  const cutoff = new Date(now.getTime() - REVIEW_AFTER_DAYS * DAY_MS);
  const floor = new Date(now.getTime() - REVIEW_MAX_DAYS * DAY_MS);
  const rows = await db
    .select()
    .from(teamOrders)
    .where(
      and(
        // Delivery is the customer milestone. Never ask for a review while a
        // package is still moving or while a second box is outstanding.
        ne(teamOrders.status, "cancelled"),
        isNull(teamOrders.reviewRequestedAt),
        isNotNull(teamOrders.deliveredAt),
        lt(teamOrders.deliveredAt, cutoff),
        gt(teamOrders.deliveredAt, floor),
      ),
    );
  return rows
    .map((o) => ({ id: o.id, reference: o.reference, teamName: o.teamName, contactName: o.contactName, phone: o.contactPhone ?? "", carrier: o.shipCarrier, trackingNumber: o.trackingNumber, shippedAt: o.shippedAt, deliveredAt: o.deliveredAt }))
    .filter((o) => o.phone.trim());
}

export async function recordReviewRequest(id: string, now = new Date()) {
  const db = getDb();
  await db.update(teamOrders).set({ reviewRequestedAt: now }).where(eq(teamOrders.id, id));
}

/** Same post-delivery review ask, for store/shop orders (buyer phone captured
 *  by Stripe at checkout). Fulfilled = shipped for these. */
export async function findOrderReviewCandidates(now = new Date()): Promise<ReviewCandidate[]> {
  if (!process.env.REVIEW_URL) return [];
  const db = getDb();
  const cutoff = new Date(now.getTime() - REVIEW_AFTER_DAYS * DAY_MS);
  const floor = new Date(now.getTime() - REVIEW_MAX_DAYS * DAY_MS);
  const rows = await db
    .select()
    .from(orders)
    .where(
      and(
        // Shipped is the real signal (a store order can ship while still
        // "paid"); only cancelled/refunded are excluded.
        notInArray(orders.status, ["cancelled", "refunded"]),
        isNull(orders.reviewRequestedAt),
        isNotNull(orders.deliveredAt),
        lt(orders.deliveredAt, cutoff),
        gt(orders.deliveredAt, floor),
      ),
    );
  return rows
    .map((o) => ({ id: o.id, reference: o.reference, teamName: "", contactName: o.customerName ?? "", phone: o.customerPhone ?? "", carrier: o.shipCarrier, trackingNumber: o.trackingNumber, shippedAt: o.shippedAt, deliveredAt: o.deliveredAt }))
    .filter((o) => o.phone.trim());
}

export async function recordOrderReviewRequest(id: string, now = new Date()) {
  const db = getDb();
  await db.update(orders).set({ reviewRequestedAt: now }).where(eq(orders.id, id));
}

/* ── Referral prompt (a week after delivery) ────────────────────────
 * Text a happy coach their referral link so they can refer another team -
 * both sides earn a free crew-neck jersey. Once per order. */
const REFERRAL_AFTER_DAYS = 8;
const REFERRAL_MAX_DAYS = 40;

export type ReferralCandidate = { id: string; reference: string; teamName: string; contactName: string; contactEmail: string; phone: string };

export async function findReferralPromptCandidates(now = new Date()): Promise<ReferralCandidate[]> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - REFERRAL_AFTER_DAYS * DAY_MS);
  const floor = new Date(now.getTime() - REFERRAL_MAX_DAYS * DAY_MS);
  const rows = await db
    .select()
    .from(teamOrders)
    .where(
      and(
        eq(teamOrders.status, "shipped"),
        isNull(teamOrders.referralPromptedAt),
        isNotNull(teamOrders.deliveredAt),
        lt(teamOrders.deliveredAt, cutoff),
        gt(teamOrders.deliveredAt, floor),
      ),
    );
  return rows
    .map((o) => ({ id: o.id, reference: o.reference, teamName: o.teamName, contactName: o.contactName, contactEmail: o.contactEmail, phone: o.contactPhone ?? "" }))
    .filter((o) => o.phone.trim() && o.contactEmail.trim());
}

export async function recordReferralPrompt(id: string, now = new Date()) {
  const db = getDb();
  await db.update(teamOrders).set({ referralPromptedAt: now }).where(eq(teamOrders.id, id));
}

/* ── Next-season reorder win-back (~a year later) ───────────────────
 * Long buying cycles: text last season's teams before this season so they
 * reorder. Their design is on file, so it's an easy yes. Once per order. */
const REORDER_MIN_DAYS = 300;
const REORDER_MAX_DAYS = 400;

export type ReorderCandidate = { id: string; reference: string; teamName: string; contactName: string; phone: string };

export async function findReorderCandidates(now = new Date()): Promise<ReorderCandidate[]> {
  const db = getDb();
  const olderThan = new Date(now.getTime() - REORDER_MIN_DAYS * DAY_MS);
  const notBefore = new Date(now.getTime() - REORDER_MAX_DAYS * DAY_MS);
  const rows = await db
    .select()
    .from(teamOrders)
    .where(
      and(
        isNull(teamOrders.reorderPromptedAt),
        isNull(teamOrders.archivedAt),
        isNotNull(teamOrders.shippedAt),
        lt(teamOrders.shippedAt, olderThan),
        gt(teamOrders.shippedAt, notBefore),
      ),
    );
  return rows
    .map((o) => ({ id: o.id, reference: o.reference, teamName: o.teamName, contactName: o.contactName, phone: o.contactPhone ?? "" }))
    .filter((o) => o.phone.trim());
}

export async function recordReorderPrompt(id: string, now = new Date()) {
  const db = getDb();
  await db.update(teamOrders).set({ reorderPromptedAt: now }).where(eq(teamOrders.id, id));
}

export async function recordAiLeadFollowUp(id: string, now = new Date()) {
  const db = getDb();
  const [row] = await db.select({ n: designLabVisitors.smsFollowUpsSent }).from(designLabVisitors).where(eq(designLabVisitors.id, id)).limit(1);
  await db
    .update(designLabVisitors)
    .set({ smsFollowUpsSent: (row?.n ?? 0) + 1, lastFollowUpAt: now })
    .where(eq(designLabVisitors.id, id));
}

/* ── Season-aware re-engagement ─────────────────────────────────────
 *
 * Cold leads (used the AI lab, gave a phone, never ordered) get one nudge
 * ahead of each busy ordering season, when teams are actually forming and
 * gearing up. Florida-tuned windows (baseball/softball skew earlier and warmer
 * here): teams order ~4-6 weeks before the season, so the SELL window is:
 *   - Spring baseball/softball: Nov 1 - Jan 31
 *   - Fall ball:                Jun 15 - Aug 15
 * Capped once per window (cooldown) so a lead hears from us each new season
 * without being spammed. Complements the ~1-year reorder win-back for past
 * customers - this targets the interested-but-never-bought pool. */
export type SeasonCampaign = { key: string; label: string };
const SEASONAL_MIN_AGE_DAYS = 45; // past the regular AI-lead cadence
const SEASONAL_MAX_AGE_DAYS = 550; // ~18 months; older leads are truly cold
const SEASONAL_COOLDOWN_DAYS = 120; // at most one seasonal ping per ~4-month window

export function currentSeasonCampaign(now = new Date()): SeasonCampaign | null {
  const [mm, dd] = now
    .toLocaleDateString("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit" })
    .split("/")
    .map(Number);
  const mmdd = mm * 100 + dd;
  if (mmdd >= 1101 || mmdd <= 131) return { key: "spring", label: "Spring baseball and softball" };
  if (mmdd >= 615 && mmdd <= 815) return { key: "fall", label: "Fall ball" };
  return null;
}

export type SeasonalCandidate = { id: string; firstName: string | null; phone: string; campaignLabel: string };

export async function findSeasonalReengagementCandidates(now = new Date()): Promise<SeasonalCandidate[]> {
  const campaign = currentSeasonCampaign(now);
  if (!campaign) return []; // not in a sell window - nothing to send
  const db = getDb();
  const visitors = await db.select().from(designLabVisitors);
  const drRows = await db.select({ email: designRequests.contactEmail }).from(designRequests);
  const converted = new Set(drRows.map((r) => (r.email ?? "").trim().toLowerCase()).filter(Boolean));

  const out: SeasonalCandidate[] = [];
  for (const v of visitors) {
    if (v.paidAt) continue; // already a customer
    if ((v.generations ?? 0) < 1) continue; // never actually designed
    const phone = toE164(v.phone);
    if (!phone) continue;
    if (v.email && converted.has(v.email.trim().toLowerCase())) continue; // became a real design request
    const ageDays = (now.getTime() - +v.createdAt) / DAY_MS;
    if (ageDays < SEASONAL_MIN_AGE_DAYS || ageDays > SEASONAL_MAX_AGE_DAYS) continue;
    if (v.lastSeasonalPromptAt && now.getTime() - +v.lastSeasonalPromptAt < SEASONAL_COOLDOWN_DAYS * DAY_MS) continue;
    out.push({ id: v.id, firstName: v.firstName, phone, campaignLabel: campaign.label });
  }
  return out;
}

export async function recordSeasonalPrompt(id: string, now = new Date()) {
  await getDb().update(designLabVisitors).set({ lastSeasonalPromptAt: now }).where(eq(designLabVisitors.id, id));
}

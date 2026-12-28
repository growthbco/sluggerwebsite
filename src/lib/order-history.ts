import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { discordProjectSummaries as summaries } from "@/db/discord-summary-schema";
import {
  crmActivity, operationalEvents, smsMessages,
  type designRequests, type teamOrderAddons, type teamOrders,
} from "@/db/schema";
import { retryTarget } from "./order-email-retry";
import { stageNames as orderStageNames } from "./team-order-stage";
import { toE164 } from "./sms";

type Order = typeof teamOrders.$inferSelect;
type Design = typeof designRequests.$inferSelect;
type Addon = typeof teamOrderAddons.$inferSelect;
type Db = ReturnType<typeof getDb>;
type Stage = "deposit" | "balance" | "full";

// Record the actual transport result, never infer a send from a saved payment link.
// A logging outage must not turn a completed invoice into a retry.
export async function recordInvoiceEmail(
  order: Pick<Order, "id" | "reference" | "contactEmail">, stage: Stage, emailed: boolean,
  db?: Pick<Db, "insert">,
  amounts?: { tax: number; credit: number; fullTax: number; fullCredit: number },
) {
  try {
    await (db ?? getDb()).insert(crmActivity).values({
      email: order.contactEmail.trim().toLowerCase(),
      actor: "Invoicing",
      action: emailed ? "Invoice email accepted" : "Invoice email unconfirmed",
      detail: { teamOrderId: order.id, order: order.reference, stage, note: stage, amounts },
    });
  } catch {
    console.error("Could not save invoice email outcome", order.reference);
  }
}

export type HistoryEvent = {
  at: string;
  channel: "Email" | "Texts" | "Discord" | "Artwork" | "Payment" | "Status";
  title: string;
  detail: string;
  issue: boolean;
  retry?: { teamOrderId: string; eventId: string; recipient: string };
  discordSummary?: string;
};

export type HistoryInput = {
  order: Order;
  design: Design | null;
  addons: Addon[];
};

// Only plain, bounded previews cross the server component boundary. Access tokens,
// checkout links, raw provider errors and attachment URLs stay on the server.
function preview(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.replace(/(?:https?:\/\/|\/(?:design|team-order)\/(?:status|manage|join)\/)\S+/gi, "[link]")
    .replace(/\s+/g, " ").trim();
  return text.length > 240 ? text.slice(0, 239) + "…" : text;
}

const stageNames = { deposit: "Deposit", full: "Full payment", balance: "Balance" };

/** Read only from the staff order and its explicit links. A same-email design,
 * a shared phone, and a Discord thread ID alone are not evidence of a send. */
export async function loadOrderHistory(db: Pick<Db, "select">, input: HistoryInput) {
  const { order, addons } = input;
  const design = input.design?.id === order.designRequestId ? input.design : null;
  const events: HistoryEvent[] = [];
  const notes: string[] = [];
  function add(
    date: Date | string | null, channel: HistoryEvent["channel"], title: string,
    detail = "", issue = false, actions?: Pick<HistoryEvent, "retry" | "discordSummary">,
  ) {
    if (!date) return;
    const stamp = new Date(date);
    if (Number.isFinite(stamp.getTime())) events.push({ at: stamp.toISOString(), channel, title, detail: preview(detail), issue, ...actions });
  }

  // A full payment may stamp both columns at the same instant. Never infer a
  // receipt from fulfillment, or invent a settlement amount from today's quote.
  const separateDeposit = order.depositPaidAt && (!order.invoicePaidAt || order.depositPaidAt < order.invoicePaidAt);
  if (separateDeposit) add(order.depositPaidAt, "Payment", "Deposit recorded");
  add(order.invoicePaidAt, "Payment", separateDeposit ? "Balance recorded" : "Full payment recorded");
  const linkedAddons = addons.filter(a => a.teamOrderId === order.id);
  for (const addon of linkedAddons) {
    if (addon.status === "paid") add(addon.paidAt, "Payment", "Add-on payment recorded");
  }
  add(order.specConfirmedAt, "Artwork", "Order details confirmed");
  add(order.printFileVerifiedAt, "Artwork", "Print file verified");
  add(order.reviewRequestedAt, "Texts", "Review request recorded");
  add(order.referralPromptedAt, "Texts", "Referral invitation recorded");
  add(order.reorderPromptedAt, "Texts", "Reorder reminder recorded");
  if (design) {
    add(design.proofSentAt, "Artwork", "Proof posted for review", design.reference);
    add(design.approvedAt, "Artwork", "Design approval recorded", design.reference);
    add(design.designerRemindedAt, "Discord", "Designer reminder posted", design.reference);
    for (const change of Array.isArray(design.changeRequests) ? design.changeRequests : []) {
      if (!change?.at) continue;
      add(change.at, "Artwork", "Changes requested", change.generalNote || change.annotations?.[0]?.note);
    }
    for (const message of Array.isArray(design.messages) ? design.messages : []) {
      if (!message?.at) continue;
      add(message.at, "Email", message.from === "client" ? "Customer message in proof thread" : "Reply saved in proof thread",
        message.text || (message.attachments?.length ? "Attachment" : ""));
    }
  } else if (order.approvedDesignUrl) {
    notes.push("Artwork is attached without a linked approval date.");
  }

  const phone = toE164(order.contactPhone);
  const designPhone = toE164(design?.contactPhone);
  const phones = [...new Set([phone, designPhone].filter((p): p is string => !!p))];
  const projects = [
    { thread: order.discordThreadId ?? design?.discordThreadId, key: `order:${order.id}` },
    ...(design ? [{ thread: design.discordThreadId, key: `design:${design.id}` }] : []),
  ].flatMap(({ thread, key }) => thread ? [and(eq(summaries.threadId, thread), eq(summaries.projectKey, key))] : []);
  const sessions = [...linkedAddons.map(a => a.stripeCheckoutSessionId), design?.designFeePaymentId]
    .filter((id): id is string => !!id?.startsWith("cs_"));

  // Sources are independent so a missing optional table never blocks the order.
  const [activity, texts, discord, alerts] = await Promise.allSettled([
    db.select({ id: crmActivity.id, email: crmActivity.email, action: crmActivity.action, actor: crmActivity.actor, at: crmActivity.createdAt, detail: crmActivity.detail })
      .from(crmActivity).where(or(
        eq(sql`${crmActivity.detail}->>'teamOrderId'`, order.id),
        design ? and(eq(sql`${crmActivity.detail}->>'designRequestId'`, design.id),
          inArray(crmActivity.action, ["Proof email accepted", "Proof email unconfirmed"])) : undefined,
        and(sql`${crmActivity.detail}->>'teamOrderId' IS NULL`, inArray(crmActivity.action, ["Reminder sent", "Reminder failed"]),
          inArray(sql`${crmActivity.detail}->>'order'`, design ? [order.reference, design.reference] : [order.reference])),
      )).orderBy(desc(crmActivity.createdAt), desc(crmActivity.id)).limit(100),
    phones.length ? db.select({ at: smsMessages.createdAt, phone: smsMessages.phone, direction: smsMessages.direction,
      body: smsMessages.body, channel: smsMessages.channel, staff: smsMessages.staff })
      .from(smsMessages).where(inArray(smsMessages.phone, phones)).orderBy(desc(smsMessages.createdAt)).limit(200) : [],
    projects.length ? db.select({ key: summaries.projectKey, synced: summaries.syncedAt, updated: summaries.updatedAt,
      pending: summaries.createPending, error: summaries.lastError, pinned: summaries.pinned })
      .from(summaries).where(or(...projects)) : [],
    db.select({ at: operationalEvents.lastSeenAt, resolved: operationalEvents.resolvedAt })
      .from(operationalEvents).where(and(
        inArray(operationalEvents.kind, ["checkout_failed", "webhook_failed"]),
        or(eq(sql`${operationalEvents.context}->>'teamOrderId'`, order.id),
          sessions.length ? inArray(sql`${operationalEvents.context}->>'sessionId'`, sessions) : undefined),
      )).orderBy(desc(operationalEvents.lastSeenAt)).limit(20),
  ]);

  if (activity.status === "rejected") notes.push("Invoice and reminder history unavailable.");
  const rows = activity.status === "fulfilled" ? activity.value : [];
  const latestStage = order.balanceInvoiceUrl ? "balance" : order.rushShipping ? "full" : "deposit";
  let hasInvoiceEmail = false;
  let pricingResolved = false;
  const outcomes = new Set<string>();
  for (const row of rows) {
    const data = (row.detail ?? {}) as Record<string, unknown>;
    const stage = data.stage === "deposit" || data.stage === "balance" || data.stage === "full" ? stageNames[data.stage] : "";
    if (row.action === "Order status changed") {
      if (data.teamOrderId !== order.id || (data.from !== "paid" && data.from !== "in_production")
          || (data.to !== "paid" && data.to !== "in_production")) continue;
      add(row.at, "Status", `${orderStageNames[data.from]} → ${orderStageNames[data.to]}`, row.actor);
    } else if (/^(Proof|Receipt) email (accepted|unconfirmed)$/.test(row.action)) {
      const proof = row.action.startsWith("Proof");
      if (proof ? !design || data.designRequestId !== design.id : data.teamOrderId !== order.id) continue;
      const kind = proof ? "proof" : "receipt-" + stage;
      const latest = !outcomes.has(kind);
      outcomes.add(kind);
      const pending = row.action.endsWith("unconfirmed");
      const retry = pending && latest ? retryTarget(order, design, row) : null;
      const result = !latest && pending ? "Later activity recorded." : data.retryClaim
        ? "Retry started. Check the provider before sending again." : data.retryOf ? "Retried by " + row.actor : "";
      add(row.at, "Email", row.action, [proof ? design?.reference : stage, result].filter(Boolean).join(" · "),
        pending && latest, retry ? { retry: { teamOrderId: order.id, eventId: row.id, recipient: retry.recipient } } : undefined);
    } else if (row.action === "Discord handoff posted" || row.action === "Discord handoff unconfirmed") {
      const failed = row.action === "Discord handoff unconfirmed";
      add(row.at, "Discord", row.action, failed
        ? stage + " · Check the thread for missing posts before sharing the roster again." : stage,
        failed, failed ? { discordSummary: "#discord-summary" } : undefined);
    } else if (row.action === "Invoice held for review") {
      add(row.at, "Payment", "Automatic invoice paused", pricingResolved ? "Later reviewed or invoiced." : "Check products and costs under Payment.", !pricingResolved);
    } else if (row.action === "Invoice pricing reviewed") {
      pricingResolved = true;
      add(row.at, "Payment", "Invoice pricing reviewed", [row.actor, stage, preview(data.reason)].filter(Boolean).join(" · "));
    } else if (row.action === "Invoice email accepted" || row.action === "Invoice email unconfirmed") {
      pricingResolved = true;
      if (data.stage === latestStage) hasInvoiceEmail = true;
      add(row.at, "Email", row.action, stage, row.action === "Invoice email unconfirmed");
    } else if (row.action === "Reminder sent" || row.action === "Reminder failed") {
      // Proof reminders can succeed over either SMS or email. The stored result
      // does not specify which one. Invoice reminders record the email result.
      const proof = data.order === design?.reference && !!design;
      const failed = row.action === "Reminder failed";
      add(row.at, proof ? "Artwork" : "Email", `${proof ? "Proof" : "Invoice"} reminder ${failed ? "failed" : "sent"}`, preview(data.note), failed);
    }
  }
  if (!hasInvoiceEmail && (order.invoiceUrl || order.fullInvoiceUrl || order.balanceInvoiceUrl)) {
    notes.push(order.balanceInvoiceUrl && order.invoiceRemindersSent < 0
      ? "Balance link ready in the portal. No invoice email requested."
      : `${stageNames[latestStage]} invoice link saved. Email send unconfirmed.`);
  }
  if (!rows.some(r => r.action === "Reminder sent" && (r.detail as { order?: string } | null)?.order === order.reference)) {
    add(order.lastInvoiceReminderAt, "Email", "Invoice reminder recorded");
  }
  if (design && !rows.some(r => r.action === "Reminder sent" && (r.detail as { order?: string } | null)?.order === design.reference)) {
    add(design.lastFollowUpAt, "Artwork", "Proof reminder recorded");
  }

  let addonTextLogged = false;
  if (texts.status === "rejected") notes.push("Text history unavailable.");
  else {
    const paymentLinks = [order.invoiceUrl, order.fullInvoiceUrl, order.balanceInvoiceUrl];
    for (const text of texts.value) {
      // A phone alone may span unrelated teams. Match a full reference or
      // exact saved link before including the message in this order.
      const words = text.body.toUpperCase().split(/[^A-Z0-9_-]+/);
      const links = (text.body.match(/https?:\/\/\S+/gi) ?? []).map(url => url.replace(/[.,!)]*$/, ""));
      const orderMatch = text.phone === phone && (words.includes(order.reference.toUpperCase()) ||
        links.some(url => paymentLinks.includes(url)
          || (order.manageToken && url.endsWith(`/team-order/manage/${order.manageToken}`))
          || (order.selfEntryToken && url.endsWith(`/team-order/join/${order.selfEntryToken}`))));
      const proofLink = design?.statusToken && links.some(url => url.endsWith(`/design/status/${design.statusToken}`));
      const designMatch = design && text.phone === (designPhone ?? phone) && (words.includes(design.reference.toUpperCase()) || proofLink);
      if (!orderMatch && !designMatch) continue;
      if (proofLink && text.direction === "out" && order.addonNudgeSentAt && Math.abs(+text.at - +order.addonNudgeSentAt) < 30_000) {
        addonTextLogged = true;
      }
      const label = text.channel === "whatsapp" ? "WhatsApp" : "SMS";
      add(text.at, "Texts", text.direction === "in" ? `${label} received` : `${label} logged · ${preview(text.staff) || "Slugger"}`, text.body);
    }
    if (texts.value.length === 200) notes.push("Text matches cover the 200 most recent messages to these numbers.");
  }
  if (!addonTextLogged) add(order.addonNudgeSentAt, "Texts", "Add-on reminder recorded");

  if (discord.status === "rejected") notes.push("Discord history unavailable.");
  else for (const row of discord.value) {
    const title = row.key.startsWith("order:") ? "Order summary" : "Design summary";
    add(row.synced, "Discord", `${title} synced and pinned`);
    const action = { discordSummary: row.key.startsWith("order:") ? "#discord-summary" : `/admin/design-requests/${design?.id}#discord-summary` };
    if (row.pending) add(row.updated, "Discord", `${title} unconfirmed`, "Check the thread before reposting.", true, action);
    else if (row.error || !row.pinned) add(row.updated, "Discord", `${title} ${row.error === "pin_failed" ? "pin failed" : row.error ? "sync failed" : "pin unconfirmed"}`, "Check the current Discord summary.", true, action);
  }
  if (alerts.status === "rejected") notes.push("Payment alerts unavailable.");
  else for (const row of alerts.value) {
    add(row.at, "Payment", "Payment processing alert", row.resolved ? "Marked resolved" : "Review in Payments.", !row.resolved);
  }
  events.sort((a, b) => b.at.localeCompare(a.at));
  return { events, notes };
}

import { automaticPriority, designerBriefText, formatDesignerDeadlines, SERVICE_PREFIXES, orderServiceTier, type DesignerBrief } from "./designer-schedule";
import { PRIORITY_PRODUCTION_DAYS, RUSH_PRODUCTION_DAYS, STANDARD_PRODUCTION_DAYS } from "./customer-policy";
import { approvedDesignOptions } from "./approved-design-options";
import { getDesignRevisionLimit } from "./design-revision-limits";
import { resolveNamePlacement } from "./name-placement";
import { isInHouseItem, isOutsourcedItem, itemKeyForSizeField, itemLabel, JERSEY_MATERIALS } from "./order-items";
import type { CustomerOrderSpec } from "./order-spec";
import { rushFeeCentsForPieces } from "./rush-pricing";
import { buildTeamOrderDiscordShippingField, isTeamOrderDiscordShippingConfirmed, type TeamOrderShippingAddress } from "./team-order-discord-shipping";

type Timestamp = Date | string | null;

/** Deliberately excludes customer contact details, cost data and manage tokens. */
export type DiscordSummaryDesign = {
  reference: string;
  teamName: string;
  status: string;
  jerseyStyle?: string | null;
  productTypes?: string[] | null;
  estimatedPieces?: string | null;
  revisionsUsed?: number | null;
  maxRevisions?: number | null;
  proofImages?: string[] | null;
  proofReviewUrls?: string[] | null;
  supersededProofUrls?: string[] | null;
  inspirationImages?: string[] | null;
  approvedDesignUrls?: string[] | null;
  approvedDesignUrl?: string | null;
  proofLabels?: Record<string, string> | null;
  approvedAt?: Timestamp;
  proofSentAt?: Timestamp;
  neededBy?: Timestamp;
  rush?: boolean | null;
  rushApprovedAt?: Timestamp;
  archivedAt?: Timestamp;
};

export type DiscordSummaryOrder = {
  reference: string;
  teamName: string;
  status: string;
  items?: string[] | null;
  jerseyStyle?: string | null;
  jerseyMaterial?: string | null;
  requiresNames?: boolean | null;
  namePlacement?: string | null;
  whiteLabel?: boolean | null;
  designerNote?: string | null;
  specialInstructions?: string | null;
  approvedDesignUrl?: string | null;
  turnaroundTier?: string | null;
  rushShipping?: boolean | null;
  rushFeeOverrideCents?: number | null;
  priorityFeeCents?: number | null;
  localPickup?: boolean | null;
  shippingAddress?: TeamOrderShippingAddress | null;
  requestedInHandAt?: Timestamp;
  promisedInHandAt?: Timestamp;
  customerDatePromised?: boolean | null;
  timelineStartAt?: Timestamp;
  manualEntryAt?: Timestamp;
  submittedAt?: Timestamp;
  specConfirmedAt?: Timestamp;
  specSnapshot?: CustomerOrderSpec | null;
  quotedTotalCents?: number | null;
  depositCents?: number | null;
  depositPaidAt?: Timestamp;
  invoicePaidAt?: Timestamp;
  printFileVerifiedAt?: Timestamp;
  printFileVerification?: { ok: boolean; mismatches?: unknown[]; dismissed?: number[] } | null;
  shippedAt?: Timestamp;
  deliveredAt?: Timestamp;
  archivedAt?: Timestamp;
};

export type DiscordSummaryRosterRow = {
  size?: string | null;
  sizes?: Record<string, string> | null;
  quantity?: number | null;
  filledBy?: string | null;
  printVerifiedAt?: Timestamp;
};

export type DiscordProjectSummaryInput = {
  schedule?: DesignerBrief;
  design?: DiscordSummaryDesign | null;
  order?: DiscordSummaryOrder | null;
  roster?: DiscordSummaryRosterRow[];
  /** Staff-authenticated record URLs, never customer manage links. */
  adminDesignUrl?: string;
  adminOrderUrl?: string;
  /** Existing designer-only action URL, supplied by the caller when appropriate. */
  designerUrl?: string;
};

type EmbedField = { name: string; value: string; inline?: boolean };
export type DiscordProjectSummaryMessage = {
  embeds: { title: string; description: string; color: number; fields: EmbedField[]; footer: { text: string } }[];
  components: { type: 1; components: { type: 2; style: 5; label: string; url: string }[] }[];
  allowed_mentions: { parse: [] };
};

export type DiscordProjectSummaryStage = "🎨 Designing" | "✅ Approved" | "👀 Awaiting Review" | "🛠️ Needs Changes" | "📋 Roster In" | "💳 Awaiting Payment" | "💰 Deposit Paid" | "💸 Paid in Full" | "🏭 In Production" | "🚚 Shipped" | "🚫 Cancelled" | "💤 Unresponsive";

function stamp(value?: Timestamp): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function day(value?: Timestamp): string | null {
  return stamp(value)?.slice(0, 10) ?? null;
}

function cents(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function money(value: number | null | undefined): string {
  const amount = cents(value);
  return amount === null ? "Unknown — verify recorded invoice/payment" : `$${(amount / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Bound display labels only. Never use this on an address or proof URL. */
function label(value: string | null | undefined, max = 150): string {
  const clean = (value ?? "").replace(/[\r\n]+/g, " ").trim().replace(/([\\`*_~|<>])/g, "\\$1");
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function webUrl(value?: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return ["https:", "http:"].includes(parsed.protocol) && !/[\s<>]/.test(value) ? value : null;
  } catch { return null; }
}

function proofState(input: DiscordProjectSummaryInput) {
  const design = input.design;
  if (!design) return { approved: [] as string[], review: [] as string[], conflicts: 0, finalApproved: false, timestamp: null as string | null };
  const superseded = new Set(design.supersededProofUrls ?? []);
  const inspiration = new Set(design.inspirationImages ?? []);
  const currentReview = new Set(design.proofReviewUrls ?? []);
  const selected = new Set(design.approvedDesignUrls ?? (design.approvedDesignUrl ? [design.approvedDesignUrl] : []));
  // The approved AI appearance remains an intake image too. Only explicit
  // selection in the current review set overrides that inspiration label.
  const current = [...new Set((design.proofReviewUrls?.length ? design.proofReviewUrls : design.proofImages ?? []).filter((url) => !superseded.has(url) && (!inspiration.has(url) || (selected.has(url) && currentReview.has(url))) && webUrl(url)))];
  const approved = [...selected].filter((url) => current.includes(url));
  const review = current.filter((url) => !selected.has(url));
  const conflicts = [...selected].filter((url) => !current.includes(url)).length;
  const timestamp = stamp(design.approvedAt);
  // An unchosen alternative may stay selectable. Only distinguish it from a
  // pending revision with exact artwork and timestamp evidence on a submitted order.
  const confirmed = input.order?.specSnapshot?.designs;
  const options = approvedDesignOptions(approved, design.proofLabels);
  const approvedAt = new Date(design.approvedAt ?? "").getTime();
  const confirmedAt = new Date(input.order?.specConfirmedAt ?? "").getTime();
  const submittedAt = new Date(input.order?.submittedAt ?? "").getTime();
  const confirmedSelection = design.status === "ordered" && submittedAt >= confirmedAt && confirmedAt >= approvedAt
    && (design.proofSentAt == null || new Date(design.proofSentAt).getTime() <= approvedAt)
    && Array.isArray(confirmed) && confirmed.length === options.length
    && options.every(({ image, label }, i) => confirmed[i]?.image === image && confirmed[i]?.label === label);
  return { approved, review, conflicts, timestamp, finalApproved: Boolean(timestamp && approved.length && (!review.length || confirmedSelection) && !conflicts && ["approved", "ordered"].includes(design.status)) };
}

function rosterCounts(order: DiscordSummaryOrder, roster: DiscordSummaryRosterRow[]) {
  const items = [...new Set(order.items ?? [])];
  const totals = new Map(items.map((key) => [key, 0]));
  const selectedByRow: string[][] = [];
  let unresolved = 0;
  let billablePieces = 0;
  for (const row of roster) {
    const quantity = Number.isSafeInteger(row.quantity ?? 1) && (row.quantity ?? 1) > 0 ? row.quantity ?? 1 : 1;
    // Include every actual item, including paid add-ons absent from order.items.
    let selected = [...new Set(Object.entries(row.sizes ?? {}).filter(([, size]) => size?.trim()).map(([key]) => itemKeyForSizeField(key)))];
    if (!selected.length && row.size?.trim()) {
      if (items.includes("jersey")) selected = ["jersey"];
      else if (items.length === 1) selected = [items[0]];
    }
    if (!selected.length) unresolved += quantity;
    selectedByRow.push(selected);
    for (const key of selected) totals.set(key, (totals.get(key) ?? 0) + quantity);
    if (row.filledBy !== "addon") billablePieces += selected.length * quantity;
  }
  return { totals, unresolved, billablePieces, selectedByRow, pieces: [...totals.values()].reduce((sum, count) => sum + count, 0) };
}

export function getDiscordProjectSummaryStage(input: DiscordProjectSummaryInput): DiscordProjectSummaryStage {
  const { order, design } = input;
  if (order?.status === "cancelled" || (!order && design?.status === "cancelled")) return "🚫 Cancelled";
  if (order?.status === "shipped" || stamp(order?.shippedAt) || stamp(order?.deliveredAt)) return "🚚 Shipped";
  if (design?.status === "changes_requested") return "🛠️ Needs Changes";
  if (order?.status === "in_production") return "🏭 In Production";
  if (order?.archivedAt || (!order && design?.archivedAt)) return "💤 Unresponsive";
  // A payment or approval alone never assigns a production-ready stage.
  if (order) {
    if (["quoted", "submitted"].includes(order.status) && !stamp(order.invoicePaidAt) && !stamp(order.depositPaidAt) && proofState(input).finalApproved) return "💳 Awaiting Payment";
    return "👀 Awaiting Review";
  }
  if (design?.status === "pending_payment") return "💳 Awaiting Payment";
  if (proofState(input).finalApproved) return "✅ Approved";
  if (["proof_sent", "approved", "ordered"].includes(design?.status ?? "")) return "👀 Awaiting Review";
  return "🎨 Designing";
}

export function isActiveDesignerProject(input: DiscordProjectSummaryInput) {
  return !(input.order ?? input.design)?.archivedAt &&
    !["🚚 Shipped", "🚫 Cancelled", "💤 Unresponsive"].includes(getDiscordProjectSummaryStage(input));
}

/** Builds one deterministic current-state message, with no DB calls or repricing. */
export function buildDiscordProjectSummary(input: DiscordProjectSummaryInput): DiscordProjectSummaryMessage {
  const { order, design } = input;
  if (!order && !design) throw new Error("A design request or team order is required for a Discord summary.");
  const roster = input.roster ?? [];
  const proofs = proofState(input);
  const fields: EmbedField[] = [];
  const holds: string[] = [];
  const refs = [design?.reference, order?.reference].filter(Boolean).map((ref) => label(ref, 80)).join(" · ");
  const title = `CURRENT SUMMARY · ${refs} · ${label(order?.teamName ?? design?.teamName, 100)}`.slice(0, 256);
  const schedule = input.schedule ?? { priority: automaticPriority(input), mockupDue: null, printFilesDue: null };
  const inactive = !isActiveDesignerProject(input);
  const handedOff = !order && design?.status === "ordered";
  const scheduleText = inactive ? "Closed or inactive · no new work assigned."
    : handedOff ? `**${SERVICE_PREFIXES[schedule.priority]} · DESIGNER QUEUE**\n${formatDesignerDeadlines(schedule)}\nDesign handed off. Follow the linked order summary and production holds.`
    : designerBriefText(schedule);
  const description = scheduleText + "\n\n" + (order
    ? `Order phase: **${label(order.status.replace(/_/g, " "), 60)}**${design ? ` · Design: **${label(design.status.replace(/_/g, " "), 60)}**` : " · Standalone order"}. This summary applies only to ${label(order.reference, 80)}.`
    : `Design phase: **${label(design!.status.replace(/_/g, " "), 60)}** · No team order included.`);
  const add = (name: string, value: string) => {
    if (name.length > 256 || value.length > 1024) throw new Error(`Discord summary field too long: ${name}`);
    fields.push({ name, value, inline: false });
  };

  if (design) add("Design review", `Revisions: ${design.revisionsUsed ?? 0} of ${getDesignRevisionLimit(design.maxRevisions)} used.\n${proofs.finalApproved ? "Final artwork approval recorded." : "Final artwork approval is not complete for the current proof batch."}\n${proofs.timestamp ? `Project approval recorded: ${proofs.timestamp}.` : "Approval timestamp: not recorded."}${stamp(design.proofSentAt) ? `\nCurrent proof sent: ${stamp(design.proofSentAt)}.` : ""}${proofs.conflicts ? `\nHOLD: ${proofs.conflicts} approved selections conflict with the current/non-superseded proof set; staff must reconcile.` : ""}`);

  if (order) {
    const counts = rosterCounts(order, roster);
    const tier = orderServiceTier(order);
    if (order.status === "cancelled") holds.push("Order is cancelled; do not produce or ship");
    if (order.archivedAt) holds.push("Order is archived; staff must review before any further work");
    if (!proofs.finalApproved) holds.push("Final artwork approval/current approved proof set needs staff verification");
    if (!stamp(order.submittedAt)) holds.push("Final roster submission is not recorded");
    if (!roster.length || counts.unresolved) holds.push("Roster quantities or product sizes need confirmation");
    const hasJersey = [...counts.totals.keys()].some((key) => ["jersey", "practice_jersey", "hockey_jersey", "flag_football_jersey"].includes(key));
    const style = label(order.jerseyStyle);
    const savedMaterial = label(order.jerseyMaterial);
    const material = order.jerseyMaterial ? label(JERSEY_MATERIALS.find((entry) => entry.key === order.jerseyMaterial)?.label ?? order.jerseyMaterial) : "Not recorded — confirm fabric";
    if (hasJersey && !style) holds.push("Garment style/cut is missing; confirm before production");
    if (hasJersey && !savedMaterial) holds.push("Jersey material is missing; confirm before production");
    const placement = resolveNamePlacement(order);
    const placementText = placement === "none" ? "No player names" : placement === "front" ? "Names on front; exact position per approved proof" : placement === "back" ? "Names on back; exact position per approved proof" : "Not separately recorded; verify the approved proof, do not assume front/back";
    if (placement === null) holds.push("Name placement needs verification against the approved proof");
    add("Physical garment specification", `Style/cut: ${style || (hasJersey ? "NOT RECORDED — confirm before production" : "See product list and approved proof")}\nJersey material: ${hasJersey ? material : "No jersey identified in the recorded item mix"}\nName placement: ${placementText}${order.whiteLabel ? "\nWhite-label: remove all Slugger branding." : ""}`);
    const notes = [order.designerNote ? `Designer note: ${order.designerNote}` : "", order.specialInstructions ? `Special instructions: ${order.specialInstructions}` : ""].filter(Boolean).join("\n");
    if (notes) add("Production notes", notes.length <= 800 ? notes : `Full production notes exceed this summary's display budget; read them before production.\n${authoritativeLink(input, "order")}`);
    const countLines = [...counts.totals].map(([key, quantity]) => `${label(itemLabel(key), 90)}: ${quantity}${isInHouseItem(key) ? " — IN-HOUSE embroidery" : isOutsourcedItem(key) ? " — outside supplier" : ""}`);
    const countText = [`${counts.pieces} ordered pieces/sets across ${roster.length} roster rows.`, ...countLines, ...(counts.unresolved ? [`${counts.unresolved} units have unresolved item/size data; not included above.`] : []), ...(roster.some((row) => row.filledBy === "addon") ? ["Includes paid add-on quantities; their checkout amounts are separate from the original-order payment below."] : []), ...(counts.totals.has("cheer_uniform") || counts.totals.has("cheer_uniform_rhinestone") ? ["Cheer top + skirt counts as one uniform set."] : [])].join("\n");
    if (countText.length <= 1024) add("Order quantities — every product", countText);
    else add("Order quantities — every product", `${counts.pieces} ordered pieces/sets across ${roster.length} roster rows. Full product breakdown exceeds Discord's field limit.\n${authoritativeLink(input, "order")}`);

    const override = cents(order.rushFeeOverrideCents);
    const savedRush = order.specSnapshot?.serviceLevel === "Rush" ? cents(order.specSnapshot.rushFeeCents) : null;
    const rushFee = override ?? savedRush ?? (counts.billablePieces > 0 ? rushFeeCentsForPieces(counts.billablePieces) : null);
    const rushSource = override !== null ? "staff override" : savedRush !== null ? "accepted specification" : "current applicable fee; historical charge unverified";
    const service = tier === "priority"
      ? `Priority · 1 week production\nManually saved premium: ${money(order.priorityFeeCents)}. Confirm staff authorization.`
      : tier === "rush"
        ? `Rush · 2 weeks production\nApplicable Rush fee: ${money(rushFee)}${rushFee === 0 ? " — waived" : ""} (${rushSource}). Shipping included. Full payment required.`
        : "Standard · 3 weeks production\nDeposit, approved artwork and final roster required.";
    add("Saved service level · billing and production", `${service}\nFee display does not add a charge or change the recorded balance. Carrier transit follows production.`);
    if (tier === "priority" && (cents(order.priorityFeeCents) ?? 0) <= 0) holds.push("Manually approved Priority premium is missing");
    const total = cents(order.quotedTotalCents) ?? (stamp(order.specConfirmedAt) ? cents(order.specSnapshot?.merchandiseSubtotalCents) : null);
    const fullPaid = Boolean(stamp(order.invoicePaidAt));
    const depositPaid = Boolean(stamp(order.depositPaidAt));
    // A staff-recorded "full" payment can carry an arbitrary amount. Without
    // an immutable payment ledger, its timestamp establishes status only.
    // Never manufacture a receipt amount from the quoted order total.
    const paid = fullPaid ? null : depositPaid ? cents(order.depositCents) : 0;
    const remaining = total === null || paid === null ? null : Math.max(0, total - paid);
    if (tier === "standard" ? !fullPaid && !depositPaid : !fullPaid) holds.push(tier === "standard" ? "Required deposit/full payment is not recorded" : "Rush/Priority requires recorded full payment");
    if (fullPaid) holds.push("Full-payment status is recorded, but actual paid/remaining amounts need staff ledger reconciliation");
    else if (total === null || paid === null) holds.push("Recorded order/payment amount is unknown; reconcile the invoice");
    if (paid !== null && total !== null && paid > total) holds.push("Recorded payment exceeds order total; reconcile before relying on balance");
    add("Original-order payment — before tax/shipping", `Recorded goods/order total: ${money(total)}\nRecorded paid: ${money(paid)}${fullPaid ? "" : depositPaid ? " (deposit recorded)" : " (no payment timestamp)"}\nRemaining: ${money(remaining)}\n${fullPaid ? `Full-payment status recorded: ${stamp(order.invoicePaidAt)}; actual paid amount not independently verified.${depositPaid ? `\nEarlier recorded deposit: ${money(order.depositCents)}.` : ""}` : depositPaid ? `Deposit: ${stamp(order.depositPaidAt)}.` : "Fulfillment status is not payment evidence."}\nRefunds/chargebacks are not reconciled here; verify the payment ledger if relevant.`);
    const requiredPaymentAt = tier === "standard" ? order.depositPaidAt ?? order.invoicePaidAt : order.invoicePaidAt;
    const prerequisites = [proofs.finalApproved ? stamp(design?.approvedAt) : null, stamp(order.submittedAt), stamp(requiredPaymentAt)];
    const derivedStart = prerequisites.every(Boolean) ? day(new Date(Math.max(...prerequisites.map((value) => new Date(value!).getTime())))) : null;
    const start = day(order.timelineStartAt);
    const days = tier === "priority" ? PRIORITY_PRODUCTION_DAYS : tier === "rush" ? RUSH_PRODUCTION_DAYS : STANDARD_PRODUCTION_DAYS;
    const firstDay = start ?? derivedStart;
    const target = firstDay ? day(new Date(Date.parse(firstDay + "T00:00:00Z") + days * 86400000)) : null;
    const requested = day(order.requestedInHandAt) ?? day(design?.neededBy);
    const promised = day(order.promisedInHandAt);
    if (order.customerDatePromised && !promised) holds.push("A date was promised but its exact date is missing");
    if (order.manualEntryAt && !start) holds.push("Manual production start date is missing");
    if (order.manualEntryAt && !requested) holds.push("Manual order's requested in-hand date is missing");
    add("Dates — request, promise and production", `Requested in-hand: ${requested ?? "Not recorded"} (customer request)\nPromised in-hand: ${promised ?? (order.customerDatePromised ? "MISSING — staff confirmation required" : "No promise recorded")}\nProduction start: ${start ? `${start} (staff-recorded timeline start)` : derivedStart ? `${derivedStart} (prerequisite-based estimate; not a release authorization)` : "Not established — prerequisites incomplete"}\nEstimated production completion: ${target ?? "Not established"}. Shipping follows production.\nRecorded timing never overrides a production hold.`);
    const delivery = { localPickup: order.localPickup ?? undefined, rushShipping: tier === "rush", shippingAddress: order.shippingAddress };
    const shipping = buildTeamOrderDiscordShippingField(delivery);
    add(shipping.name, shipping.value);
    if (order.localPickup !== true && !isTeamOrderDiscordShippingConfirmed(delivery)) holds.push("DO NOT SHIP: delivery method/recipient/full destination is not confirmed");
    const factoryRows = roster.filter((_, index) => counts.selectedByRow[index].some((key) => !isInHouseItem(key) && !isOutsourcedItem(key)));
    const qa = order.printFileVerification;
    const remainingMismatches = (qa?.mismatches ?? []).filter((_, index) => !(qa?.dismissed ?? []).includes(index)).length;
    const qaVerified = Boolean(factoryRows.length && stamp(order.printFileVerifiedAt) && factoryRows.every((row) => stamp(row.printVerifiedAt)) && (!qa || qa.ok || Boolean(qa.mismatches?.length && remainingMismatches === 0)));
    if (factoryRows.length && !qaVerified) holds.push("Print-file QA for all current factory pieces is not fully verified");
    add("Print-file QA / production release", !factoryRows.length && counts.pieces > 0 ? "No factory-made pieces identified; in-house/outside-supplier production still requires staff release." : qaVerified ? `QA recorded for all current factory rows: ${stamp(order.printFileVerifiedAt)}. Staff must confirm production release.` : "DO NOT PRINT: current factory roster/print-file QA is incomplete or needs staff verification.");
    add("Current holds / staff action", holds.length ? holds.map((hold) => `• ${hold}`).join("\n") : "No missing prerequisite evidence found in this summary. Staff must confirm production release; payment and artwork approval alone do not authorize printing.");
  } else {
    const products = (design!.productTypes ?? []).map((product) => label(product, 70)).join(", ") || "Not recorded";
    add("Design scope", `Products: ${products.length > 400 ? `Full product list exceeds this summary's display budget. ${authoritativeLink(input, "design")}` : products}\nGarment style/cut: ${label(design!.jerseyStyle) || "NOT RECORDED — confirm before production"}\nExpected quantity: ${label(design!.estimatedPieces, 50) || "Not recorded"} (intake estimate; no final roster)\nMaterial/name placement: confirm on the team order and approved proof.`);
    add("Requested timing", `Requested in-hand: ${day(design!.neededBy) ?? "Not recorded"}\n${design!.rush ? `Rush requested; ${stamp(design!.rushApprovedAt) ? "staff service review recorded" : "availability needs staff confirmation"}. No order-level fee or promise established here.` : "No order service level or promised date recorded here."}\nProduction start: not established without the team order prerequisites.`);
  }

  const footer = { text: "Current saved records · event history remains below · staff review required for production release" };
  const textSize = () => title.length + description.length + footer.text.length + fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  const proofFields: EmbedField[] = [];
  const approvedLabels = new Map(approvedDesignOptions(proofs.approved, design?.proofLabels).map(({ image, label }) => [image, label]));
  const proofGroup = (name: string, urls: string[]) => {
    if (!urls.length) return;
    let block = "";
    let part = 1;
    for (const url of urls) {
      const line = `${label(approvedLabels.get(url) ?? design?.proofLabels?.[url], 70) || `Proof ${urls.indexOf(url) + 1}`}\n<${url}>`;
      if (line.length > 1024) { proofFields.push({ name, value: "OVERFLOW" }); return; }
      if (block && block.length + line.length + 2 > 1024) { proofFields.push({ name: `${name}${part > 1 ? ` (${part})` : ""}`, value: block }); part++; block = ""; }
      block += `${block ? "\n\n" : ""}${line}`;
    }
    if (block) proofFields.push({ name: `${name}${part > 1 ? ` (${part})` : ""}`, value: block });
  };
  proofGroup("Current approved artwork — exact saved URLs", proofs.approved);
  proofGroup("Current review — NOT APPROVED", proofs.review);
  if (!proofs.approved.length) {
    add("Current approved artwork", !design && webUrl(order?.approvedDesignUrl) ? "Standalone order has saved artwork; approval timestamp/current version is not independently verified.\n" + (order!.approvedDesignUrl!.length < 800 ? `<${order!.approvedDesignUrl}>` : authoritativeLink(input, "order")) : "No verified current approved proof URL. Do not use an older draft or inspiration image as approved artwork.");
  }
  const proofSize = proofFields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  if (proofFields.some((field) => field.value === "OVERFLOW") || textSize() + proofSize > 5650 || fields.length + proofFields.length > 24) {
    add("Complete current proof set", `${proofs.approved.length} current approved selections; ${proofs.review.length} current review proofs (NOT APPROVED). Full exact URLs exceed Discord's display limits.\n${authoritativeLink(input, design ? "design" : "order")}`);
  } else fields.push(...proofFields);
  // Optional long details can use the authoritative record; keep safety holds,
  // shipping addresses, payment evidence and exact proof links intact.
  for (const name of ["Production notes", "Order quantities — every product"]) {
    if (textSize() <= 5700) break;
    const field = fields.find((entry) => entry.name === name);
    if (field && field.value.length > 250) field.value = `Complete ${name.toLowerCase()} exceed Discord's combined display budget; read the full record before production.\n${authoritativeLink(input, "order")}`;
  }
  if (textSize() > 5700 || fields.length > 25) throw new Error("Discord project summary exceeds safe embed limits; inspect unusually long saved fields.");
  const buttons = [["Staff order record", input.adminOrderUrl], ["Staff design record", input.adminDesignUrl], ["Designer workspace", input.designerUrl]]
    .filter((entry): entry is [string, string] => Boolean(webUrl(entry[1]) && entry[1]!.length <= 512))
    .map(([buttonLabel, url]) => ({ type: 2 as const, style: 5 as const, label: buttonLabel, url }));
  return {
    embeds: [{ title, description, color: order && holds.length ? 0xf59e0b : proofs.finalApproved ? 0x16a34a : 0x2563eb, fields, footer }],
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
    allowed_mentions: { parse: [] },
  };
}

function authoritativeLink(input: DiscordProjectSummaryInput, kind: "design" | "order"): string {
  const url = webUrl(kind === "design" ? input.adminDesignUrl : input.adminOrderUrl);
  if (!url || url.length > 800) throw new Error(`A bounded staff ${kind} record URL is required to display oversized summary details safely.`);
  return `Full authoritative ${kind} record: <${url}>`;
}

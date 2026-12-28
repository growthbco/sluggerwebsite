import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { teamOrders, designRequests } from "@/db/schema";
import { createTeamOrder, getById, getRoster } from "@/lib/team-orders";
import { buildDeliveryTimeline } from "@/lib/delivery-timeline";
import { emailOrderTimelineConfirmation } from "@/lib/email";

import { pantsRosterIssue, rosterRowIssue } from "@/lib/roster-validation";
import { garmentPriceIssue } from "@/lib/garment-price-guard";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const manualTeamOrderSchema = z
  .object({
    reorderId: z.uuid().optional(),
    confirmReorder: z.boolean().optional(),
    copyRoster: z.boolean().optional(),
    teamName: z.string().trim().min(1, "Team name is required."),
    contactName: z.string().trim().min(1, "Contact name is required."),
    contactEmail: z.string().trim().email("Enter a valid contact email."),
    contactPhone: z.string().trim().optional().default(""),
    sport: z.string().trim().optional().default(""),
    items: z.array(z.string().trim().min(1)).min(1, "Select at least one item."),
    localPickup: z.boolean().default(false),
    specialInstructions: z.string().trim().max(4000).optional().default(""),
    productionStartDate: z.string().regex(DATE_ONLY, "Production start date is required."),
    serviceLevel: z.enum(["standard", "rush", "priority"]),
    requestedInHandDate: z.string().regex(DATE_ONLY, "Requested in-hand date is required."),
    customerDatePromised: z.boolean(),
    promisedInHandDate: z.string().optional().default(""),
    priorityFeeCents: z.number().int().min(0).default(0),
  })
  .superRefine((value, ctx) => {
    if (value.customerDatePromised && !DATE_ONLY.test(value.promisedInHandDate)) {
      ctx.addIssue({ code: "custom", path: ["promisedInHandDate"], message: "Enter the date you promised the customer." });
    }
    if (!value.customerDatePromised && value.promisedInHandDate) {
      ctx.addIssue({ code: "custom", path: ["promisedInHandDate"], message: "Remove the promised date or mark that a date was promised." });
    }
    if (value.serviceLevel === "priority" && value.priorityFeeCents <= 0) {
      ctx.addIssue({ code: "custom", path: ["priorityFeeCents"], message: "Enter the one-week Priority premium." });
    }
    if (value.serviceLevel !== "priority" && value.priorityFeeCents !== 0) {
      ctx.addIssue({ code: "custom", path: ["priorityFeeCents"], message: "A custom premium applies only to Priority orders." });
    }
  });

export type ManualTeamOrderInput = z.infer<typeof manualTeamOrderSchema>;

/** Preserve an HTML date field as a calendar day instead of UTC midnight,
 * which would display as the previous date in Eastern time. */
function calendarDate(value: string): Date {
  return new Date(`${value}T12:00:00-04:00`);
}

export async function createManualTeamOrder(raw: unknown, actor = "Staff") {
  if (raw && typeof raw === "object" && "mode" in raw) {
    return createDepositDraft(raw, actor);
  }
  const parsed = manualTeamOrderSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false as const,
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: parsed.error.issues[0]?.message ?? "Check the required manual-order fields.",
    };
  }

  const input = parsed.data;
  const source=input.reorderId?await getById(input.reorderId):null;
  if(input.reorderId && (!source || !input.confirmReorder || source.status==="cancelled" ||
     source.contactEmail.trim().toLowerCase()!==input.contactEmail.trim().toLowerCase())) {
    return {ok:false as const,fieldErrors:{},error:"Confirm a current order for the same customer before reordering."};
  }
  const roster=source && input.copyRoster ? await getRoster(source.id) : [];
  for (const [index, row] of roster.entries()) {
    const issue = pantsRosterIssue(row, input.items);
    if (issue) return { ok: false as const, fieldErrors: {},
      error: "Row " + (index + 1) + " — " + issue + " Uncheck Include roster to enter new sizes." };
  }
  const created = await createTeamOrder({
    ...(source && {
      jerseyStyle:source.jerseyStyle??undefined, jerseyMaterial:source.jerseyMaterial??undefined,
      requiresNames:source.requiresNames, namePlacement:source.namePlacement??undefined,
      designRequestId:source.designRequestId??undefined,
      reorder:{reference:source.reference,actor,roster,approvedDesignUrl:source.approvedDesignUrl,
        instructions:input.specialInstructions, localPickup:input.localPickup}
    }),
    teamName: input.teamName,
    contactName: input.contactName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone || undefined,
    sport: input.sport || undefined,
    items: input.items,
    rushShipping: input.serviceLevel === "rush",
    manualTimeline: {
      startAt: calendarDate(input.productionStartDate),
      tier: input.serviceLevel,
      requestedInHandAt: calendarDate(input.requestedInHandDate),
      customerDatePromised: input.customerDatePromised,
      promisedInHandAt: input.customerDatePromised ? calendarDate(input.promisedInHandDate) : undefined,
      priorityFeeCents: input.serviceLevel === "priority" ? input.priorityFeeCents : 0,
    },
  });

  if (!source) await getDb()
    .update(teamOrders)
    .set({
      status: "in_production",
      localPickup: input.localPickup,
      specialInstructions: input.specialInstructions || null,
      source: "Manual entry",
      updatedAt: new Date(),
    })
    .where(eq(teamOrders.id, created.id));

  const timeline = buildDeliveryTimeline({
    timelineStartAt: calendarDate(input.productionStartDate),
    requestedInHandAt: calendarDate(input.requestedInHandDate),
    promisedInHandAt: input.customerDatePromised ? calendarDate(input.promisedInHandDate) : null,
    tier: input.serviceLevel,
    localPickup: input.localPickup,
  });
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://sluggerathletics.com";
  const emailed = await emailOrderTimelineConfirmation({
    to: input.contactEmail,
    teamName: input.teamName,
    reference: created.reference,
    timeline,
    localPickup: input.localPickup,
    manageUrl: `${site}/team-order/manage/${created.manageToken}`,
  });

  return { ok: true as const, ...created, emailed };
}

const draftSchema = z.strictObject({
  mode: z.literal("deposit"),
  designId: z.uuid(),
  revision: z.string().regex(/^\d+$/),
  contactEmail: z.email(),
  teamName: z.string().trim().min(1).max(150),
  serviceLevel: z.literal("standard"),
  productionStart: z.literal("after_deposit"),
  requestedInHand: z.literal("asap"),
  customerDatePromised: z.literal(false),
  confirmProofReplacement: z.literal(true),
  jerseyStyle: z.enum(["Standard Crew Neck", "V-Neck"]),
  jerseyMaterial: z.enum(["dry-fit", "mesh"]),
  unitCents: z.number().int().positive().max(100000),
  instructions: z.string().trim().max(4000),
  proofs: z.array(z.strictObject({
    label: z.string().trim().min(1).max(60),
    url: z.string().max(512).regex(/^https:\/\/wnbdipjkyfozqxrj\.public\.blob\.vercel-storage\.com\/design-proofs\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/),
  })).min(1).max(8),
  roster: z.array(z.strictObject({
    design: z.string().trim().min(1).max(60),
    name: z.string().trim().max(100),
    number: z.string().trim().max(12),
    sizes: z.strictObject({ jersey: z.string().min(1) }),
    notes: z.string().max(500).optional(),
  })).min(1).max(200),
});

export function validateDepositDraft(raw: unknown) {
  const result = draftSchema.safeParse(raw);
  if (!result.success) return { error: result.error.issues[0].path.join(".") + " — " + result.error.issues[0].message };
  const input = result.data;
  const issue = garmentPriceIssue(input);
  if (issue) return { error: issue };
  const labels = input.proofs.map(p => p.label);
  if (new Set(labels.map(l => l.toLowerCase())).size !== labels.length ||
      new Set(input.proofs.map(p => p.url)).size !== labels.length ||
      input.proofs.some(p => !p.url.includes("/design-proofs/" + input.designId + "-") ||
        !input.roster.some(r => r.design === p.label))) {
    return { error: "Provide one distinct proof per roster design." };
  }
  for (const [index, row] of input.roster.entries()) {
    const issue = rosterRowIssue(row, ["jersey"], "Baseball", input.proofs);
    if (issue || !labels.includes(row.design)) return { error: "Row " + (index + 1) + " — " + (issue || "Check the design.") };
  }
  return { input };
}

async function createDepositDraft(raw: unknown, actor: string) {
  const fail = (error: string) => ({ ok: false as const, error, fieldErrors: {} });
  const result = validateDepositDraft(raw);
  if (!result.input) return fail(result.error);
  const input = result.input;
  const db = getDb();
  const [design] = await db.select().from(designRequests).where(eq(designRequests.id, input.designId)).limit(1);
  if (!design || design.contactEmail.trim().toLowerCase() !== input.contactEmail.toLowerCase() ||
      design.status !== "proof_sent" || !design.statusToken || design.archivedAt || design.rush || design.whiteLabel ||
      design.approvedAt || design.approvedDesignUrl || design.approvedDesignUrls?.length ||
      !/baseball/i.test(design.sport ?? "")) {
    return fail("Select an active, standard baseball request awaiting approval for this customer.");
  }
  const [existing] = await db.select({ reference: teamOrders.reference }).from(teamOrders)
    .where(eq(teamOrders.designRequestId, design.id)).limit(1);
  if (existing) return fail("An order already exists for this request — " + existing.reference);
  const created = await createTeamOrder({
    teamName: input.teamName, contactName: design.contactName, contactEmail: design.contactEmail,
    contactPhone: design.contactPhone ?? undefined, designRequestId: design.id,
    discordThreadId: design.discordThreadId ?? undefined, sport: "Baseball", items: ["jersey"],
    jerseyStyle: input.jerseyStyle, jerseyMaterial: input.jerseyMaterial,
    requiresNames: input.roster.some(r => !!r.name),
    namePlacement: input.roster.some(r => !!r.name) ? "back" : "none",
  }, { ...input, design, actor });
  return { ok: true as const, id: created.id, reference: created.reference, emailed: false };
}

import assert from "node:assert/strict";
import { buildDiscordProjectSummary, getDiscordProjectSummaryStage, type DiscordProjectSummaryInput, type DiscordProjectSummaryMessage } from "../src/lib/discord-project-summary-format";
import type { CustomerOrderSpec } from "../src/lib/order-spec";

const approvedUrl = "https://assets.example/current-final.png";
const draftUrl = "https://assets.example/current-draft.png";
const oldUrl = "https://assets.example/superseded-proof.png";
const inspirationUrl = "https://assets.example/customer-inspiration.png";
const approvedAt = new Date("2026-09-01T12:00:00Z");
const paidAt = new Date("2026-09-02T12:00:00Z");
const input: DiscordProjectSummaryInput = {
  design: {
    reference: "DR-EXAMPLE", teamName: "Example Team", status: "approved", revisionsUsed: 3,
    proofImages: [oldUrl, approvedUrl], proofReviewUrls: [approvedUrl], supersededProofUrls: [oldUrl],
    inspirationImages: [inspirationUrl], approvedDesignUrls: [approvedUrl], approvedDesignUrl: approvedUrl,
    proofLabels: { [approvedUrl]: "Final jersey" }, approvedAt,
  },
  order: {
    reference: "TO-EXAMPLE", teamName: "Example Team", status: "quoted", items: ["jersey", "fitted_hat", "socks"],
    jerseyStyle: "Full Button", jerseyMaterial: "polyester", requiresNames: true, namePlacement: "back",
    quotedTotalCents: 144600, depositCents: 72400, depositPaidAt: paidAt, invoicePaidAt: null,
    turnaroundTier: "rush", rushShipping: true, rushFeeOverrideCents: 10000,
    submittedAt: approvedAt, localPickup: false,
    requestedInHandAt: new Date("2026-09-15T00:00:00Z"), promisedInHandAt: new Date("2026-09-20T00:00:00Z"),
    timelineStartAt: new Date("2026-09-03T00:00:00Z"),
    shippingAddress: { name: "Actual Recipient", line1: "100 Real Street", line2: "Suite 4", city: "Ocala", state: "FL", postalCode: "34470", country: "US", confirmationSource: "stripe_checkout_shipping", checkoutSessionId: "cs_confirmed" },
    designerNote: "Use the light gray trim.", specialInstructions: "Keep the approved sleeve layout.",
  },
  roster: [
    { sizes: { jersey: "Large", fitted_hat: "L/XL", socks: "Adult L/XL" }, quantity: 12 },
    { sizes: { hoodie: "Medium" }, quantity: 2, filledBy: "addon" },
  ],
  adminDesignUrl: "https://slugger.example/admin/design/record-id",
  adminOrderUrl: "https://slugger.example/admin/team-order/record-id",
};

function output(overrides: Partial<DiscordProjectSummaryInput> = {}): DiscordProjectSummaryMessage {
  return buildDiscordProjectSummary({ ...input, ...overrides });
}

function flatten(message: DiscordProjectSummaryMessage): string {
  return message.embeds.map((embed) => [embed.title, embed.description, ...embed.fields.map((field) => `${field.name}\n${field.value}`), embed.footer.text].join("\n")).join("\n");
}

function field(message: DiscordProjectSummaryMessage, name: string): string {
  return message.embeds.flatMap((embed) => embed.fields).find((entry) => entry.name.includes(name))?.value ?? "";
}

function validLimits(message: DiscordProjectSummaryMessage) {
  let size = 0;
  for (const embed of message.embeds) {
    assert.ok(embed.title.length <= 256);
    assert.ok(embed.description.length <= 4096);
    assert.ok(embed.fields.length <= 25);
    size += embed.title.length + embed.description.length + embed.footer.text.length;
    for (const entry of embed.fields) {
      assert.ok(entry.name.length <= 256, entry.name);
      assert.ok(entry.value.length <= 1024, entry.name);
      size += entry.name.length + entry.value.length;
    }
  }
  assert.ok(size <= 5700, `Embed uses ${size} characters; must reserve transport footer room`);
  assert.deepEqual(message.allowed_mentions, { parse: [] });
}

const base = output();
validLimits(base);
assert.match(flatten(base), /DR-EXAMPLE.*TO-EXAMPLE/);
assert.match(field(base, "Original-order payment"), /total: \$1,446\.00\nRecorded paid: \$724\.00/);
assert.match(field(base, "Original-order payment"), /Remaining: \$722\.00/);
assert.match(field(base, "Original-order payment"), /Refunds\/chargebacks/);
assert.match(field(base, "Saved service"), /\$100\.00/);
assert.match(field(base, "Current holds"), /requires recorded full payment/);
assert.match(field(base, "Current holds"), /Print-file QA/);
assert.match(field(base, "Order quantities"), /38 ordered pieces\/sets/);
assert.match(field(base, "Order quantities"), /Fitted Hat: 12 — IN-HOUSE/);
assert.match(field(base, "Order quantities"), /Socks: 12/);
assert.match(field(base, "Order quantities"), /Heavyweight Hoodie: 2/);
assert.match(field(base, "Order quantities"), /separate from the original-order payment/);
assert.match(field(base, "Physical garment"), /Full Button/);
assert.match(field(base, "Physical garment"), /Names on back/);
assert.match(field(base, "Production notes"), /Use the light gray trim/);
assert.match(field(base, "SHIP TO"), /Actual Recipient\n100 Real Street\nSuite 4\nOcala, FL 34470\nUS/);
assert.match(field(base, "Dates"), /Requested in-hand: 2026-09-15/);
assert.match(field(base, "Dates"), /Promised in-hand: 2026-09-20/);
assert.match(field(base, "Dates"), /Production start: 2026-09-03/);
assert.match(field(base, "Design review"), /3 of 10/);
assert.match(field(base, "Design review"), /2026-09-01 12:00:00 UTC/);
assert.ok(flatten(base).includes(approvedUrl));
assert.ok(!flatten(base).includes(oldUrl));
assert.ok(!flatten(base).includes(inspirationUrl));
assert.equal(getDiscordProjectSummaryStage(input), "👀 Awaiting Review");
assert.equal(getDiscordProjectSummaryStage({ ...input, order: { ...input.order!, depositPaidAt: null } }), "💳 Awaiting Payment");
assert.equal(getDiscordProjectSummaryStage({ ...input, order: { ...input.order!, status: "in_production" }, design: { ...input.design!, status: "changes_requested" } }), "🛠️ Needs Changes");
assert.equal(getDiscordProjectSummaryStage({ ...input, order: { ...input.order!, status: "paid" }, design: { ...input.design!, status: "changes_requested" } }), "🛠️ Needs Changes");

const waived = output({ order: { ...input.order!, rushFeeOverrideCents: 0 } });
assert.match(field(waived, "Saved service"), /Rush · 2 weeks/);
assert.match(field(waived, "Saved service"), /\$0\.00 — waived/);
assert.match(field(waived, "Saved service"), /Full payment required/);
assert.equal(field(waived, "Original-order payment"), field(base, "Original-order payment"));

const paid = output({ order: { ...input.order!, invoicePaidAt: paidAt } });
assert.match(field(paid, "Original-order payment"), /Recorded paid: Unknown/);
assert.match(field(paid, "Original-order payment"), /Remaining: Unknown/);
assert.match(field(paid, "Original-order payment"), /Full-payment status recorded/);
assert.match(field(paid, "Original-order payment"), /actual paid amount not independently verified/);
assert.match(field(paid, "Original-order payment"), /Earlier recorded deposit: \$724\.00/);
assert.ok(!field(paid, "Original-order payment").includes("Remaining: $0.00"));
assert.match(field(paid, "Current holds"), /actual paid\/remaining amounts need staff ledger reconciliation/);
assert.match(field(paid, "Current holds"), /Print-file QA/);
assert.equal(getDiscordProjectSummaryStage({ ...input, order: { ...input.order!, status: "paid", invoicePaidAt: paidAt } }), "👀 Awaiting Review");

const shipped = output({ order: { ...input.order!, status: "shipped", shippedAt: paidAt } });
assert.match(field(shipped, "Original-order payment"), /Recorded paid: \$724\.00/);
assert.match(field(shipped, "Original-order payment"), /Remaining: \$722\.00/);
assert.equal(getDiscordProjectSummaryStage({ ...input, order: { ...input.order!, status: "shipped" } }), "🚚 Shipped");

const unknown = output({ order: { ...input.order!, quotedTotalCents: null, depositCents: null } });
assert.match(field(unknown, "Original-order payment"), /total: Unknown/);
assert.match(field(unknown, "Original-order payment"), /Recorded paid: Unknown/);
assert.match(field(unknown, "Original-order payment"), /Remaining: Unknown/);
assert.ok(!field(unknown, "Original-order payment").includes("$0.00"));
const unknownFull = output({ order: { ...input.order!, quotedTotalCents: null, invoicePaidAt: paidAt } });
assert.match(field(unknownFull, "Original-order payment"), /Recorded paid: Unknown/);

const snapshot = { serviceLevel: "Rush", rushFeeCents: 0, merchandiseSubtotalCents: 144600 } as CustomerOrderSpec;
const selected = { ...input.design!, status: "ordered", proofReviewUrls: [approvedUrl, draftUrl] };
const confirmed = { ...input.order!, specConfirmedAt: approvedAt, specSnapshot: { ...snapshot, designs: [{ image: approvedUrl, label: "Final jersey" }] } };
const selectedOnly = output({ design: selected, order: confirmed });
assert.match(field(selectedOnly, "Design review"), /Final artwork approval recorded/);
assert.ok(field(selectedOnly, "Current review — NOT APPROVED").includes(draftUrl));
assert.match(field(output({ design: selected }), "Current holds"), /Final artwork approval/);
assert.match(field(output({ design: { ...selected, proofSentAt: paidAt }, order: confirmed }), "Current holds"), /Final artwork approval/);
assert.match(field(output({ design: { ...selected, status: "proof_sent" }, order: confirmed }), "Current holds"), /Final artwork approval/);
assert.match(field(output({ design: { ...selected, proofLabels: { [approvedUrl]: "Other" } }, order: confirmed }), "Current holds"), /Final artwork approval/);
const accepted = output({ order: { ...input.order!, quotedTotalCents: null, specConfirmedAt: approvedAt, specSnapshot: snapshot, rushFeeOverrideCents: null } });
assert.match(field(accepted, "Original-order payment"), /total: \$1,446\.00/);
assert.match(field(accepted, "Saved service"), /\$0\.00 — waived \(accepted specification\)/);
const oldStandard = output({ order: { ...input.order!, specSnapshot: { ...snapshot, serviceLevel: "Standard" }, rushFeeOverrideCents: null } });
assert.match(field(oldStandard, "Saved service"), /\$100\.00/);
assert.ok(!field(oldStandard, "Saved service").includes("waived"));

const noShipping = output({ order: { ...input.order!, shippingAddress: null } });
assert.match(flatten(noShipping), /ADDRESS NOT CONFIRMED/);
assert.match(field(noShipping, "Current holds"), /DO NOT SHIP/);
const unconfirmed = output({ order: { ...input.order!, shippingAddress: { ...input.order!.shippingAddress!, confirmationSource: undefined } } });
assert.match(flatten(unconfirmed), /ADDRESS NOT CONFIRMED/);
assert.ok(!flatten(unconfirmed).includes("100 Real Street"));
const longAddress = output({ order: { ...input.order!, shippingAddress: { ...input.order!.shippingAddress!, line1: "x".repeat(900) } } });
validLimits(longAddress);
assert.match(flatten(longAddress), /DO NOT SHIP/);
assert.ok(!flatten(longAddress).includes("x".repeat(100)));
const pickup = output({ order: { ...input.order!, localPickup: true } });
assert.match(flatten(pickup), /Free local pickup/);
assert.ok(!flatten(pickup).includes("100 Real Street"));

const draft = output({ design: { ...input.design!, status: "proof_sent", approvedAt: null, approvedDesignUrls: [], approvedDesignUrl: null, proofReviewUrls: [draftUrl], proofImages: [oldUrl, approvedUrl, draftUrl] } });
assert.match(flatten(draft), /Current review — NOT APPROVED/);
assert.ok(flatten(draft).includes(draftUrl));
assert.ok(!flatten(draft).includes(approvedUrl));
assert.match(field(draft, "Current approved artwork"), /No verified current approved proof URL/);
const conflict = output({ design: { ...input.design!, approvedDesignUrls: [oldUrl, approvedUrl] } });
assert.match(field(conflict, "Design review"), /1 approved selections conflict/);
assert.ok(!flatten(conflict).includes(oldUrl));
assert.match(field(conflict, "Current holds"), /Final artwork approval/);

const aiConceptUrl = "https://assets.example/selected-ai-concept.png";
const aiDesign = {
  ...input.design!, approvedDesignUrls: [aiConceptUrl, aiConceptUrl], approvedDesignUrl: aiConceptUrl,
  proofImages: [aiConceptUrl, draftUrl], proofReviewUrls: [aiConceptUrl, inspirationUrl],
  inspirationImages: [aiConceptUrl, inspirationUrl], proofLabels: { [aiConceptUrl]: "Selected AI appearance" },
};
const unchangedAiDesign = structuredClone(aiDesign);
const aiApproved = output({ design: aiDesign });
validLimits(aiApproved);
assert.deepEqual(aiDesign, unchangedAiDesign);
assert.equal(field(aiApproved, "Current approved artwork").split(aiConceptUrl).length - 1, 1, "The selected current AI appearance is shown exactly once despite also being inspiration");
assert.ok(!flatten(aiApproved).includes(inspirationUrl), "Other current intake references are not approved or review proofs");
assert.ok(!flatten(aiApproved).includes(draftUrl), "Historical drafts stay excluded");
assert.match(field(aiApproved, "Design review"), /Final artwork approval recorded/);
assert.equal(field(aiApproved, "Original-order payment"), field(base, "Original-order payment"));
assert.equal(field(aiApproved, "Print-file QA"), field(base, "Print-file QA"));
assert.match(field(aiApproved, "Current holds"), /requires recorded full payment/);
assert.match(field(aiApproved, "Current holds"), /Print-file QA/);
const aiOutsideCurrent = output({ design: { ...aiDesign, proofReviewUrls: [draftUrl] } });
assert.ok(!flatten(aiOutsideCurrent).includes(aiConceptUrl));
assert.match(field(aiOutsideCurrent, "Design review"), /1 approved selections conflict/);
assert.match(field(aiOutsideCurrent, "Current holds"), /Final artwork approval/);
const aiHistoricalOnly = output({ design: { ...aiDesign, proofReviewUrls: null } });
assert.ok(!flatten(aiHistoricalOnly).includes(aiConceptUrl), "proofImages alone cannot promote selected inspiration into approved artwork");
const aiUnselected = output({ design: { ...aiDesign, status: "proof_sent", approvedAt: null, approvedDesignUrls: [], approvedDesignUrl: null } });
assert.ok(!flatten(aiUnselected).includes(aiConceptUrl), "Current inspiration without explicit approval stays excluded");
assert.match(field(aiUnselected, "Current holds"), /Final artwork approval/);
const aiSuperseded = output({ design: { ...aiDesign, supersededProofUrls: [aiConceptUrl] } });
assert.ok(!flatten(aiSuperseded).includes(aiConceptUrl), "Supersession wins even when selection and current-review references survive");
assert.match(field(aiSuperseded, "Design review"), /1 approved selections conflict/);
const aiReplaced = output({ design: { ...aiDesign, status: "proof_sent", approvedAt: null, approvedDesignUrls: [], approvedDesignUrl: null, proofReviewUrls: [draftUrl], supersededProofUrls: [aiConceptUrl] } });
assert.ok(!flatten(aiReplaced).includes(aiConceptUrl));
assert.ok(field(aiReplaced, "Current review — NOT APPROVED").includes(draftUrl));
assert.match(field(aiReplaced, "Current approved artwork"), /No verified current approved proof URL/);
const aiWithNewProduct = output({ design: { ...aiDesign, status: "proof_sent", proofReviewUrls: [aiConceptUrl, draftUrl] } });
assert.ok(field(aiWithNewProduct, "Current approved artwork").includes(aiConceptUrl));
assert.ok(field(aiWithNewProduct, "Current review — NOT APPROVED").includes(draftUrl));
assert.match(field(aiWithNewProduct, "Current holds"), /Final artwork approval/);
const aiMissingTimestamp = output({ design: { ...aiDesign, approvedAt: null } });
assert.match(field(aiMissingTimestamp, "Current holds"), /Final artwork approval/, "Selection does not bypass timestamp evidence");

const designOnly = output({ order: null, roster: [] });
validLimits(designOnly);
assert.match(flatten(designOnly), /3 of 10/);
assert.ok(!flatten(designOnly).includes("Original-order payment"));
assert.equal(getDiscordProjectSummaryStage({ design: input.design }), "✅ Approved");
const standalone = output({ design: null, order: { ...input.order!, approvedDesignUrl: approvedUrl } });
assert.match(field(standalone, "Current approved artwork"), /approval timestamp\/current version is not independently verified/);
assert.match(field(standalone, "Current holds"), /Final artwork approval/);
const missingStyle = output({ order: { ...input.order!, jerseyStyle: null, jerseyMaterial: null, namePlacement: null } });
validLimits(missingStyle);
assert.match(field(missingStyle, "Current holds"), /Garment style\/cut is missing/);
assert.match(field(missingStyle, "Physical garment"), /NOT RECORDED/);
assert.ok(!field(missingStyle, "Physical garment").includes("Crew"));

const proofs = Array.from({ length: 30 }, (_, index) => `https://assets.example/${index}-${"x".repeat(180)}.png`);
const manyProofs = output({ design: { ...input.design!, proofReviewUrls: proofs, proofImages: proofs, approvedDesignUrls: proofs } });
validLimits(manyProofs);
assert.match(field(manyProofs, "Complete current proof set"), /30 current approved/);
assert.ok(field(manyProofs, "Complete current proof set").includes(input.adminDesignUrl!));

const priority = output({ order: { ...input.order!, turnaroundTier: "priority", priorityFeeCents: 27500 } });
assert.match(field(priority, "Saved service"), /Priority · 1 week/);
assert.match(field(priority, "Saved service"), /\$275\.00/);
assert.equal(field(priority, "Original-order payment"), field(base, "Original-order payment"));
const invalidPriority = output({ order: { ...input.order!, turnaroundTier: "priority", priorityFeeCents: 0 } });
assert.match(field(invalidPriority, "Current holds"), /Manually approved Priority premium is missing/);

const verifiedRows = input.roster!.map((row) => ({ ...row, printVerifiedAt: paidAt }));
const verified = output({ order: { ...input.order!, invoicePaidAt: paidAt, printFileVerifiedAt: paidAt, printFileVerification: { ok: true } }, roster: verifiedRows });
assert.match(field(verified, "Print-file QA"), /QA recorded for all current factory rows/);
assert.match(field(verified, "Current holds"), /staff ledger reconciliation/);
assert.match(field(verified, "Print-file QA"), /Staff must confirm production release/);
const cancelled = output({ order: { ...input.order!, status: "cancelled", invoicePaidAt: paidAt, printFileVerifiedAt: paidAt }, roster: verifiedRows });
assert.match(field(cancelled, "Current holds"), /Order is cancelled; do not produce or ship/);

const pressure = output({
  design: { ...input.design!, status: "proof_sent", approvedAt: null, approvedDesignUrls: [oldUrl], proofReviewUrls: proofs },
  order: { ...input.order!, status: "cancelled", archivedAt: paidAt, turnaroundTier: "priority", priorityFeeCents: 0, manualEntryAt: paidAt, timelineStartAt: null, requestedInHandAt: null, promisedInHandAt: null, customerDatePromised: true, submittedAt: null, jerseyStyle: null, jerseyMaterial: null, namePlacement: null, quotedTotalCents: null, depositCents: null, shippingAddress: null, designerNote: "Production note. ".repeat(45), specialInstructions: "Review every approved detail." },
});
validLimits(pressure);
assert.match(field(pressure, "Current holds"), /Order is cancelled/);
assert.match(field(pressure, "Current holds"), /DO NOT SHIP/);

// Restrict disclosure to intentional fields even when callers pass complete DB records.
const privateOrder = { ...input.order!, contactEmail: "private@example.com", contactPhone: "352-555-9999", designerCostCents: 100, paymentNote: "private staff finance note", manageToken: "private-manage-token" };
const privateOutput = JSON.stringify(output({ order: privateOrder }));
for (const secret of ["private@example.com", "352-555-9999", "private staff finance note", "private-manage-token", "designerCostCents"]) assert.ok(!privateOutput.includes(secret));

console.log("Passed Discord current-summary formatter: recorded payments, fees, current proofs, full shipping, all products, safe holds and embed limits.");

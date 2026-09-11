import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeTeamOrderQuote } from "../src/lib/team-order-pricing";
import { applyStaffRushServiceDisplay, buildCustomerOrderSpec, serviceLevelForOrder } from "../src/lib/order-spec";
import { shouldChargeAdditionalTeamOrderShipping } from "../src/lib/team-order-shipping";
import { renderTeamOrderInvoice } from "../src/lib/email";

const order = { teamName: "Shared Rush Test", items: ["jersey"], rushShipping: true };
const roster = (quantity: number) => [{ sizes: { jersey: "Adult Medium" }, quantity }];
const quote = (quantity: number, override?: number | null) => computeTeamOrderQuote(
  { ...order, rushFeeOverrideCents: override }, roster(quantity),
);

assert.equal(quote(1).rushFeeCents, 10_000);
assert.equal(quote(49).rushFeeCents, 10_000);
assert.equal(quote(50).rushFeeCents, 15_000);
assert.equal(quote(75).rushFeeCents, 15_000);
for (const quantity of [1, 49, 50, 75]) {
  assert.equal(quote(quantity, 0).rushFeeCents, 0, "Explicit zero waives only the Rush fee");
  assert.equal(quote(quantity, 10_000).rushFeeCents, 10_000, "Explicit $100 wins over either default tier");
  for (const invalid of [undefined, null, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(quote(quantity, invalid).rushFeeCents, quantity < 50 ? 10_000 : 15_000,
      "An absent or invalid override must fall back to normal pricing");
  }
}
for (const override of [0, 10_000]) {
  assert.equal(computeTeamOrderQuote({ ...order, rushFeeOverrideCents: override }, []).rushFeeCents, 0);
  assert.equal(computeTeamOrderQuote({ ...order, rushShipping: false, rushFeeOverrideCents: override }, roster(50)).rushFeeCents, 0);
  assert.equal(computeTeamOrderQuote({ ...order, rushFeeOverrideCents: override }, [
    { ...roster(50)[0], filledBy: "addon" },
  ]).rushFeeCents, 0, "Already-paid add-ons alone cannot trigger a new fee");
}

const first = quote(12, 10_000);
const second = quote(12, 0);
assert.equal(first.totalCents - second.totalCents, 10_000);
assert.deepEqual(first.lines, second.lines, "Waiving Rush must not change merchandise prices");
assert.equal(shouldChargeAdditionalTeamOrderShipping(order), false);
const waivedSpec = buildCustomerOrderSpec(order, roster(12), null, second);
assert.equal(waivedSpec.serviceLevel, "Rush");
assert.equal(waivedSpec.rushFeeCents, 0);
assert.match(waivedSpec.productionWindow, /Rush fee waived; direct shipping included/);
assert.doesNotMatch(waivedSpec.productionWindow, /\$100/);
assert.match(serviceLevelForOrder(order, 10_000).productionWindow, /\$100 includes shipping/);
assert.match(serviceLevelForOrder(order, 15_000).productionWindow, /\$150 includes shipping/);
assert.match(waivedSpec.productionWindow, /full payment/);
assert.equal(serviceLevelForOrder({ ...order, turnaroundTier: "priority" }, 0).serviceLevel, "Priority");
assert.equal(serviceLevelForOrder({ ...order, rushShipping: false }, 0).serviceLevel, "Standard");

const savedStandardSpec = Object.freeze(buildCustomerOrderSpec(
  { ...order, rushShipping: false, localPickup: true }, roster(10),
  { colors: "Original black", designs: [{ label: "Original approved artwork", image: "https://example.com/original.png" }] },
  computeTeamOrderQuote({ ...order, rushShipping: false }, roster(10)),
));
const savedBefore = structuredClone(savedStandardSpec);
const liveRushSpec = { ...waivedSpec, requestedInHandDate: "2026-09-24" };
const overlaidSpec = applyStaffRushServiceDisplay(savedStandardSpec, liveRushSpec, { ...order, rushFeeOverrideCents: 0 });
assert.equal(overlaidSpec.serviceLevel, "Rush");
assert.match(overlaidSpec.productionWindow, /Rush fee waived; direct shipping included/);
assert.equal(overlaidSpec.requestedInHandDate, "2026-09-24");
assert.equal(overlaidSpec.deliveryMethod, "Ship directly to me");
assert.equal(overlaidSpec.taxAndShipping, liveRushSpec.taxAndShipping);
const serviceDisplayKeys = new Set(["serviceLevel", "productionWindow", "requestedInHandDate", "deliveryMethod", "taxAndShipping"]);
for (const key of Object.keys(savedStandardSpec) as Array<keyof typeof savedStandardSpec>) {
  if (!serviceDisplayKeys.has(key)) assert.deepEqual(overlaidSpec[key], savedStandardSpec[key], `Preserve accepted ${key}`);
}
assert.deepEqual(savedStandardSpec, savedBefore, "Display overlay must never mutate the saved acceptance snapshot");
assert.strictEqual(overlaidSpec.priceLines, savedStandardSpec.priceLines);
assert.strictEqual(overlaidSpec.designs, savedStandardSpec.designs);
for (const invalid of [undefined, null, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  assert.strictEqual(applyStaffRushServiceDisplay(savedStandardSpec, liveRushSpec, { ...order, rushFeeOverrideCents: invalid }), savedStandardSpec);
}
assert.strictEqual(applyStaffRushServiceDisplay(savedStandardSpec, liveRushSpec, { rushShipping: false, rushFeeOverrideCents: 0 }), savedStandardSpec);
assert.equal(applyStaffRushServiceDisplay(savedStandardSpec, liveRushSpec, { ...order, rushFeeOverrideCents: 10_000 }).serviceLevel, "Rush");

const customerSnapshotOnly = { ...order, specSnapshot: { rushFeeCents: 0 } };
assert.equal(computeTeamOrderQuote(customerSnapshotOnly, roster(12)).rushFeeCents, 10_000,
  "Customer acceptance snapshots cannot grant a staff pricing waiver");
const invoicingSource = readFileSync(new URL("../src/lib/team-order-invoicing.ts", import.meta.url), "utf8");
assert.match(invoicingSource, /const rushRequiresFullPayment = stage === "deposit" && order\.rushShipping/,
  "Rush full-payment requirement depends on service, not fee amount");
const invoice = renderTeamOrderInvoice({
  teamName: order.teamName, reference: "TEST-SHARED-RUSH", stage: "full",
  lines: second.lines, totalCents: second.totalCents, dueCents: second.totalCents,
  taxDueCents: 0, taxExempt: true, shipCents: 0, shippingIncludedWithRush: true,
  payUrl: "https://example.com/pay",
});
assert.match(invoice.html, /Rush production starts once full payment is received/);
assert.match(invoice.html, /included with Rush/);
assert.doesNotMatch(invoice.html, /50% deposit/);
console.log("PASS: Rush defaults, explicit staff fees/waiver, invalid fallback, unchanged goods/acceptance, full-payment/shipping terms, and service display overlay");

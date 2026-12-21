import assert from "node:assert/strict";
import {
  customInvoiceCredit,
  customInvoiceListPrice,
  customInvoiceRows,
  parseVendorCost,
  reviewCustomInvoice,
} from "../src/lib/custom-invoice-review";

for (const [name, expected] of [
  ["Custom Polo - Pin-Dot", 3500],
  ["Polo", 3500],
  ["Full-button jersey", 3500],
  ["Microfiber Full Button Shirt", 4200],
  ["Bowling Shirt (Camp Collar)", 4200],
  ["quarter zip jersey", 4000],
  ["v-neck jersey", 3000],
  ["Flag football spandex shorts", 2800],
  ["Flag Football Jersey", 2800],
  ["Shorts", 2500],
  ["Shipping for polos", null],
  ["Jersey", null],
  ["Custom design deposit", null],
  ["Flag football shirt + shorts", null],
] as const) assert.equal(customInvoiceListPrice(name), expected, name);

assert.equal(parseVendorCost("0"), 0);
assert.equal(parseVendorCost("14.50"), 1450);
assert.equal(parseVendorCost(".55"), 55);
for (const cost of ["", " ", "14x", "1.555", "0.999", "-10", "Infinity"]) {
  assert.equal(parseVendorCost(cost), null);
}

// Keep costs aligned after filtering empty rows. Extra fields are never
// passed to Stripe, the email renderer, invoice storage or the item library.
const input = [
  { name: " Polo ", unitPriceCents: 2800, quantity: 3, cost: "14", vendorCostCents: 1400 },
  { name: "", unitPriceCents: 500, cost: "999" },
  { name: "Shipping", unitPriceCents: 4600, quantity: 1, cost: "92.39" },
];
const rows = customInvoiceRows(input);
assert.deepEqual(rows.map(({ line }) => line), [
  { name: "Polo", quantity: 3, unitPriceCents: 2800, description: undefined },
  { name: "Shipping", quantity: 1, unitPriceCents: 4600, description: undefined },
]);
const review = reviewCustomInvoice(rows, input.map((row) => row.cost), 1000);
assert.equal(review.checks[0].belowListCents, 2100);
assert.equal(review.checks[1].lossCents, 4639);
assert.equal(review.netCents, 12000);
assert.equal(review.knownCostCents, 13439);
assert.equal(review.marginCents, -1439);
assert.equal(review.minimumLossCents, 1439);

const partial = reviewCustomInvoice(rows, ["50"], 0);
assert.equal(partial.missing, 1);
assert.equal(partial.marginCents, null);
assert.equal(partial.marginPct, null);
assert.equal(partial.minimumLossCents, 2000);
const known = reviewCustomInvoice(rows, ["14", "", "0"], 0);
assert.equal(known.marginCents, 8800);
assert.equal(known.missing, 0);
assert.equal(customInvoiceCredit(13000, 18000), 12900);
assert.equal(customInvoiceCredit(99, 100), 0);
const capped = customInvoiceRows(Array(21).fill({ name: "Item", unitPriceCents: 500, quantity: 1000 }));
assert.equal(capped.length, 20);
assert.equal(capped[0].line.quantity, 999);
console.log("Custom invoice review passed");

import assert from "node:assert/strict";
import { getTeamOrderPaymentSummary, isTeamOrderPaidInFull } from "../src/lib/team-order-payment-state";

const depositPaidAt = new Date("2026-08-31T16:21:40.560Z");
const invoicePaidAt = new Date("2026-09-09T12:00:00.000Z");
const depositOnly = {
  totalCents: 144600,
  depositCents: 72300,
  depositPaidAt,
  invoicePaidAt: null,
};

for (const rushShipping of [true, false]) {
  for (const status of ["submitted", "quoted", "in_production", "paid", "shipped"]) {
    const order = { ...depositOnly, rushShipping, status, shippedAt: status === "shipped" ? new Date() : null };
    assert.equal(isTeamOrderPaidInFull(order), false, `${status} is not evidence of full payment`);
    assert.deepEqual(getTeamOrderPaymentSummary(order), {
      paidInFull: false, paidCents: 72300, balanceCents: 72300,
    }, `${rushShipping ? "Rush" : "Standard"} deposit stays partial after ${status}`);
    assert.deepEqual(getTeamOrderPaymentSummary({ ...order, invoicePaidAt }), {
      paidInFull: true, paidCents: 144600, balanceCents: 0,
    }, `Recorded full payment stays paid after ${status}`);
  }
}

assert.deepEqual(getTeamOrderPaymentSummary({ ...depositOnly, depositPaidAt: null }), {
  paidInFull: false, paidCents: 0, balanceCents: 144600,
}, "Unpaid Rush orders owe the full total, not zero");
assert.deepEqual(getTeamOrderPaymentSummary({ ...depositOnly, depositCents: 50000 }), {
  paidInFull: false, paidCents: 50000, balanceCents: 94600,
}, "Use the actual recorded deposit, not an assumed half");
assert.deepEqual(getTeamOrderPaymentSummary({ ...depositOnly, depositPaidAt: null, invoicePaidAt }), {
  paidInFull: true, paidCents: 144600, balanceCents: 0,
}, "Full payment does not require a separate deposit timestamp");
assert.deepEqual(getTeamOrderPaymentSummary({ ...depositOnly, totalCents: null }), {
  paidInFull: false, paidCents: 72300, balanceCents: null,
}, "Do not invent a balance for an unquoted order");
assert.deepEqual(getTeamOrderPaymentSummary({ ...depositOnly, depositCents: 150000 }), {
  paidInFull: false, paidCents: 150000, balanceCents: 0,
}, "Never display a negative balance or infer full-payment confirmation");

console.log("Passed team-order payment-state checks, including shipped Rush deposit-only regression.");

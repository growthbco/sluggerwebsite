/** Offline only. Capture the outgoing email body and the in-memory activity row. */
import assert from "node:assert/strict";
import { crmActivity, type designRequests, type teamOrders } from "../src/db/schema";
import { trackDiscordHandoff, notificationCurrent, recordNotificationEmail, retryNotificationEmail } from "../src/lib/order-notification";

async function main() {
  const at = new Date("2026-12-20T18:00:00.123Z");
  const later = new Date(at.getTime() + 1);
  const order = {
    id: "order", reference: "TO-TEST", teamName: "Test", designRequestId: "design",
    contactEmail: "coach@example.test", manageToken: "manage-secret", status: "draft",
  } as typeof teamOrders.$inferSelect;
  const design = {
    id: "design", reference: "DR-TEST", teamName: "Test", contactEmail: "design@example.test",
    status: "proof_sent", proofImages: ["first", "second"], approvedDesignUrl: "first",
    statusToken: "proof-secret", proofSentAt: at,
  } as typeof designRequests.$inferSelect;
  const proof = { designRequestId: design.id, proofAt: at.toISOString() };
  const receipt = { teamOrderId: order.id, stage: "deposit" as const, paidAt: at.toISOString() };
  const proofAttempt = "Proof email unconfirmed";
  const receiptAttempt = "Receipt email unconfirmed";
  const records: (typeof crmActivity.$inferInsert)[] = [];
  const db = {
    insert: (table: unknown) => {
      assert.equal(table, crmActivity);
      return { values: (row: typeof crmActivity.$inferInsert) => records.push(row) };
    },
  } as unknown as Parameters<typeof recordNotificationEmail>[3];
  const withSecrets = { ...proof, url: "https://example.test/proof-secret" };
  for (const accepted of [false, true]) {
    await recordNotificationEmail(" Design@Example.Test ", accepted, withSecrets, db);
    await recordNotificationEmail(order.contactEmail, accepted, receipt, db);
  }
  assert.equal(records[0].email, design.contactEmail);
  assert.deepEqual(records.map(r => r.detail), [proof, receipt, proof, receipt]);
  assert.deepEqual(records.map(r => r.action), [proofAttempt, receiptAttempt, "Proof email accepted", "Receipt email accepted"]);

  await trackDiscordHandoff(order, "deposit", async () => false, db);
  await trackDiscordHandoff(order, "balance", async () => true, db);
  assert.deepEqual(records.slice(-2).map(r => r.action), ["Discord handoff unconfirmed", "Discord handoff posted"]);
  assert.deepEqual(records.at(-1)?.detail, { teamOrderId: order.id, stage: "balance" });

  const deposit = { ...order, depositPaidAt: at };
  const full = { ...deposit, invoicePaidAt: at };
  const balance = { ...deposit, invoicePaidAt: later };
  const paid = { ...receipt, stage: "full" };
  const final = { ...receipt, stage: "balance", paidAt: later.toISOString() };
  assert.equal(notificationCurrent(order, design, proofAttempt, proof), true);
  assert.equal(notificationCurrent(order, { ...design, proofSentAt: later }, proofAttempt, proof), false);
  assert.equal(notificationCurrent(order, { ...design, supersededProofUrls: ["second"] }, proofAttempt, proof), false);
  assert.equal(notificationCurrent(order, { ...design, status: "approved" }, proofAttempt, proof), false);
  assert.equal(notificationCurrent(deposit, design, proofAttempt, proof), false);
  assert.equal(notificationCurrent(deposit, design, "Receipt email accepted", receipt), false);
  assert.equal(notificationCurrent(full, null, receiptAttempt, { ...paid, stage: "balance" }), false);
  assert.equal(notificationCurrent(balance, null, receiptAttempt, { ...final, stage: "full" }), false);
  assert.equal(notificationCurrent(balance, null, receiptAttempt, { ...final, paidAt: at.toISOString() }), false);

  const original = globalThis.fetch;
  const key = process.env.BREVO_API_KEY;
  const calls: { to: {email: string}[]; htmlContent: string }[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    calls.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 201 });
  };
  process.env.BREVO_API_KEY = "offline";
  try {
    assert.equal(await retryNotificationEmail(order, null, proofAttempt, proof), false);
    assert.equal(await retryNotificationEmail(balance, design, receiptAttempt, receipt), false);
    assert.equal(calls.length, 0);
    assert.ok(await retryNotificationEmail(order, design, proofAttempt, proof));
    assert.ok(await retryNotificationEmail(deposit, null, receiptAttempt, receipt));
    assert.ok(await retryNotificationEmail(full, null, receiptAttempt, paid));
    assert.ok(await retryNotificationEmail(balance, null, receiptAttempt, final));
    assert.deepEqual(calls.map(c => c.to[0].email), [design.contactEmail, order.contactEmail, order.contactEmail, order.contactEmail]);
    assert.match(calls[0].htmlContent, /design\/status\/proof-secret/);
    assert.match(calls[1].htmlContent, /50% deposit/);
    for (const call of calls.slice(2)) assert.match(call.htmlContent, /paid in full/);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = key;
  }
  console.log("PASS proof and receipt email recording, stale event rejection, and email-only retries");
}

void main();

// Offline only. Run with node --require tsx/cjs scripts/test-order-email-retry.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const schema = require("../src/db/schema");
const { teamOrders, designRequests, crmActivity } = schema;

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);
  const db = drizzle(pg);
  const calls = [];
  const proofAction = "Proof email unconfirmed";
  const receiptAction = "Receipt email unconfirmed";
  let role = "staff";
  let delivered = true;
  mock("../src/db", { getDb: () => db, dbEnabled: () => true });
  mock("../src/lib/admin-auth", {
    requireApiRole: async area => {
      assert.equal(area, "money");
      return role === "staff" || role === "owner"
        ? { ok: true, session: { name: "Retry tester", role } }
        : { ok: false, status: 403 };
    },
  });
  mock("../src/lib/order-notification", {
    notificationCurrent(order, design, action, detail) {
      if (action === proofAction) {
        return design?.id === detail.designRequestId && detail.proofAt === design?.proofSentAt?.toISOString();
      }
      if (action !== receiptAction || detail.teamOrderId !== order.id) return false;
      const paidAt = detail.stage === "deposit" ? order.depositPaidAt : order.invoicePaidAt;
      return ["deposit", "full", "balance"].includes(detail.stage) && detail.paidAt === paidAt?.toISOString();
    },
    async retryNotificationEmail(order, design, action, detail) {
      calls.push({ orderId: order.id, designId: design?.id, action, detail });
      // Leave the provider in flight long enough for a competing claim.
      await delay(25);
      return delivered;
    },
  });
  const { POST } = require("../src/app/api/admin/team-order/retry-email/route");
  const contact = { contactEmail: "retry@example.invalid", contactName: "Example", teamName: "Demo" };
  const proofSentAt = new Date("2026-12-01T09:00:00.000Z");
  const depositPaidAt = new Date("2026-12-02T09:00:00.000Z");
  const invoicePaidAt = new Date("2026-12-03T09:00:00.000Z");
  const [design] = await db.insert(designRequests).values({
    ...contact, reference: "TEST-DESIGN", statusToken: "test-token", proofSentAt, productTypes: ["Polo"],
  }).returning();
  // The same email is deliberately attached to different orders.
  const [order, other] = await db.insert(teamOrders).values([
    { ...contact, reference: "TEST-ORDER", designRequestId: design.id, depositPaidAt, invoicePaidAt },
    { ...contact, reference: "TEST-OTHER", depositPaidAt, invoicePaidAt },
  ]).returning();
  const proof = { designRequestId: design.id, proofAt: proofSentAt.toISOString() };
  const receipt = { teamOrderId: order.id, stage: "balance", paidAt: invoicePaidAt.toISOString() };
  let sequence = 0;
  async function event(action, detail, email = contact.contactEmail) {
    const createdAt = new Date(Date.now() - 60000 + sequence++ * 100);
    const [row] = await db.insert(crmActivity).values({ email, action, actor: "Test", detail, createdAt }).returning();
    return row.id;
  }
  function retry(eventId, teamOrderId = order.id) {
    return POST(new Request("https://example.invalid/api/admin/team-order/retry-email", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamOrderId, eventId }),
    }));
  }
  async function reject(eventId, teamOrderId, status) {
    const previous = calls.length;
    const res = await retry(eventId, teamOrderId);
    assert.ok(res.status >= 400 && res.status < 500, `Expected client error, received ${res.status}`);
    if (status) assert.equal(res.status, status);
    assert.equal(calls.length, previous, "Rejected requests cannot send mail");
  }

  const oldProofId = await event(proofAction, proof);
  const oldReceiptId = await event(receiptAction, receipt);
  for (const blocked of ["designer", "follow_up"]) {
    role = blocked;
    await reject(oldProofId, order.id, 403);
  }
  role = "staff";
  await reject("invalid", order.id, 400);
  await reject(randomUUID());
  await reject(oldProofId, other.id);
  await reject(oldReceiptId, other.id);
  await reject(await event(receiptAction, receipt, "previous@example.invalid"));
  await reject(await event(proofAction, proof, "previous@example.invalid"));
  await reject(await event(proofAction, { ...proof, proofAt: depositPaidAt.toISOString() }));
  await reject(await event(receiptAction, { ...receipt, paidAt: depositPaidAt.toISOString() }));
  await reject(await event("Invoice email unconfirmed", receipt));
  await reject(await event("Proof email accepted", proof));
  await reject(await event("Receipt email accepted", receipt));
  await reject(oldProofId);
  await reject(oldReceiptId);
  assert.equal(calls.length, 0);

  const proofId = await event(proofAction, proof);
  const receiptId = await event(receiptAction, receipt);
  for (const [id, action] of [[proofId, proofAction], [receiptId, receiptAction]]) {
    const count = calls.length;
    const responses = await Promise.all([retry(id), retry(id)]);
    assert.equal(responses.filter(r => r.ok).length, 1, "Only one concurrent retry can win");
    assert.ok(responses.some(r => r.status === 409), "An already-claimed retry must conflict");
    assert.equal(calls.length, count + 1, "One provider call per event");
    assert.equal(calls[count].action, action);
    assert.equal(calls[count].orderId, order.id);
    if (action === proofAction) assert.equal(calls[count].designId, design.id);
    else assert.equal(calls[count].detail.stage, "balance");
    await reject(id);
    const log = await db.select().from(crmActivity);
    assert.equal(log.find(e => e.id === id).detail.retriedBy, "Retry tester");
    const outcomes = log.filter(e => e.detail.retryOf === id);
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].action, action.replace("unconfirmed", "accepted"));
    assert.equal(outcomes[0].email, contact.contactEmail);
  }

  // A failed provider attempt must never be presented as a confirmed delivery.
  role = "owner";
  delivered = false;
  const depositId = await event(receiptAction, { ...receipt, stage: "deposit", paidAt: depositPaidAt.toISOString() });
  const failed = await retry(depositId);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].detail.stage, "deposit");
  assert.equal(failed.status, 502);
  await reject(depositId);
  const next = (await db.select().from(crmActivity)).filter(e => e.detail.retryOf === depositId);
  assert.equal(next.length, 1);
  assert.equal(next[0].action, receiptAction);
  assert.ok(!next[0].detail.retryClaim, "New attempt must remain eligible for a manual retry");
  console.log("Passed offline proof and receipt retry access, event scope, freshness, duplicate and failure checks.");
}

const pg = new PGlite();
run(pg).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());

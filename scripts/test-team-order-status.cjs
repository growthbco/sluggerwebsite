// node --require tsx/cjs scripts/test-team-order-status.cjs
// Offline integration test. The real route writes only to in-memory Postgres.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { generateDrizzleJson, generateMigration } = require("drizzle-kit/api");
const { drizzle } = require("drizzle-orm/pglite");
const { eq, sql } = require("drizzle-orm");
const schema = require("../src/db/schema");
const { teamOrders, crmActivity } = schema;
const { canAccessApi } = require("../src/lib/admin-auth");
const { teamOrderReceipts, getTeamOrderPaymentSummary } = require("../src/lib/team-order-payment-state");

function stub(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function test(db) {
  let session = null;
  let network = 0;
  global.fetch = async () => { network++; throw Error("Test forbids network requests"); };
  stub("../src/db", { dbEnabled: () => true, getDb: () => db });
  stub("../src/lib/admin-auth", {
    requireApiRole: async area => {
      assert.equal(area, "money");
      if (!session) return { ok: false, status: 401 };
      if (!canAccessApi(session.role, area)) return { ok: false, status: 403 };
      return { ok: true, session };
    },
  });
  const { POST } = require("../src/app/api/admin/team-order/status/route");
  const owner = { name: "Test Owner", role: "owner" };
  const staff = { name: "Test Staff", role: "staff" };
  const paidAt = new Date("2025-03-12T12:00:00Z");
  const earlier = new Date("2025-02-28T12:00:00Z");
  const email = "team@example.invalid";
  const seed = async (overrides = {}) => {
    const [row] = await db.insert(teamOrders).values({
      reference: "TO-" + randomUUID(), teamName: "Example Hockey", contactName: "Coach",
      contactEmail: email, status: "paid", quotedTotalCents: 120000, depositCents: 60000,
      depositPaidAt: paidAt, invoicePaidAt: paidAt, paymentNote: "Paid by check",
      invoiceUrl: "https://example.invalid/deposit", fullInvoiceUrl: "https://example.invalid/full",
      balanceInvoiceUrl: "https://example.invalid/balance", shippingChargedCents: 1200,
      shippingProtectionCents: 450, updatedAt: paidAt, ...overrides,
    }).returning();
    return row;
  };
  const read = async id => (await db.select().from(teamOrders).where(eq(teamOrders.id, id)))[0];
  const events = () => db.select().from(crmActivity).orderBy(crmActivity.createdAt, crmActivity.id);
  const request = body => POST(new Request("https://example.invalid/api/admin/team-order/status", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  const production = teamOrderId => ({ teamOrderId, from: "paid", to: "in_production" });
  const ready = teamOrderId => ({ teamOrderId, from: "in_production", to: "paid" });
  async function reject(body, status) {
    const response = await request(body);
    assert.equal(response.status, status, JSON.stringify(body));
  }

  const full = await seed();
  const action = production(full.id);
  await reject(action, 401);
  for (const role of ["designer", "follow_up"]) {
    session = { role, name: "Restricted" };
    await reject(action, 403);
  }
  session = owner;
  for (const body of ["{", null, [], {}, { teamOrderId: full.id },
    { ...action, teamOrderId: "not-an-id" }, { ...action, from: "submitted" },
    { ...action, invoicePaidAt: null }, { ...action, actor: "Impersonation" },
    ...["paid", "cancelled", "shipped", "draft", "quoted", "collecting", "submitted", "production", null]
      .map(to => ({ ...action, to }))]) {
    await reject(body, 400);
  }
  await reject(production(randomUUID()), 409);
  await reject(ready(full.id), 409);
  assert.deepEqual(await read(full.id), full);
  for (const overrides of [
    { status: "cancelled" }, { status: "shipped" }, { shippedAt: paidAt },
    { deliveredAt: paidAt, localPickup: true }, { archivedAt: paidAt },
    { invoicePaidAt: null }, { status: "in_production", invoicePaidAt: null },
    { status: "in_production", invoicePaidAt: null, depositPaidAt: null },
  ]) {
    const row = await seed(overrides);
    await reject(row.status === "in_production" ? ready(row.id) : production(row.id), 409);
    assert.deepEqual(await read(row.id), row);
  }
  assert.deepEqual(await events(), [], "Rejected requests must not log a successful change");

  async function transition(before, body, actor) {
    session = actor;
    const audit = await events();
    const response = await request(body);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, body.to);
    const after = await read(before.id);
    assert.deepEqual(after, { ...before, status: body.to, updatedAt: after.updatedAt });
    assert.deepEqual(teamOrderReceipts(after), teamOrderReceipts(before));
    assert.deepEqual(getTeamOrderPaymentSummary({ ...after, totalCents: after.quotedTotalCents }),
      { paidInFull: true, paidCents: 120000, balanceCents: 0 });
    // A replay from a stale tab must neither update the order nor append another event.
    await reject(body, 409);
    assert.deepEqual(await read(before.id), after);
    const newEvents = (await events()).filter(event => !audit.some(prev => prev.id === event.id));
    assert.equal(newEvents.length, 1);
    const [event] = newEvents;
    assert.equal(event.actor, actor.name);
    assert.equal(event.email, email);
    assert.equal(event.action, "Order status changed");
    assert.equal(event.detail.teamOrderId, before.id);
    assert.equal(event.detail.from, body.from);
    assert.equal(event.detail.to, body.to);
    return after;
  }
  const split = await seed({ depositPaidAt: earlier, depositCents: 47000 });
  const legacy = await seed({ depositPaidAt: null });
  const inProduction = await transition(full, action, owner);
  // A later delivery of the checkout event cannot put the job back in
  // the Paid lane, move its receipt date, or send another notification.
  process.env.STRIPE_WEBHOOK_SECRET = "offline-fixture";
  let stage;
  stub("../src/lib/stripe", { getStripe: () => ({ webhooks: {
    constructEvent: () => ({ type: "checkout.session.completed", data: { object: {
      metadata: { kind: "team_order_invoice", teamOrderId: full.id, stage },
    } } }),
  } }) });
  const webhook = require("../src/app/api/stripe/webhook/route");
  for (stage of ["full", "balance", "deposit"]) {
    const res = await webhook.POST(new Request("https://example.invalid/api/stripe/webhook", {
      method: "POST", headers: { "stripe-signature": "fixture" }, body: "{}",
    }));
    assert.equal(res.status, 200);
    assert.deepEqual(await read(full.id), inProduction);
  }
  await transition(inProduction, ready(full.id), staff);
  assert.deepEqual(await read(split.id), split, "Status is scoped to one order, not a contact");
  await transition(split, production(split.id), staff);
  await transition(legacy, production(legacy.id), owner);
  // Force an audit failure in the disposable database. The status change and
  // activity insert must either both commit or both roll back.
  const snapshot = await read(full.id);
  const audit = await events();
  await db.execute(sql`ALTER TABLE crm_activity ADD CONSTRAINT offline_failure CHECK (false) NOT VALID`);
  await reject(action, 500);
  assert.deepEqual(await read(full.id), snapshot);
  assert.deepEqual(await events(), audit);
  assert.equal(network, 0);
  console.log("PASS team order status permissions, validation, lifecycle guards, replay, audit and payment preservation");
}

async function main() {
  const sql = new PGlite();
  try {
    const ddl = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
    for (const statement of ddl) await sql.exec(statement);
    await test(drizzle(sql));
  } finally {
    await sql.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

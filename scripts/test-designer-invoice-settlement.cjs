// node --require tsx/cjs scripts/test-designer-invoice-settlement.cjs
// Isolated Postgres, no production credentials or outbound notifications.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { drizzle } = require("drizzle-orm/pglite");
const { getTableColumns, getTableName, eq } = require("drizzle-orm");
const { teamOrders, teamOrderRoster, designerInvoices, orders, orderItems } = require("../src/db/schema");

function mock(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

async function run(pg) {
  const db = drizzle(pg);
  for (const table of [teamOrders, teamOrderRoster, designerInvoices, orders, orderItems]) {
    const cols = Object.values(getTableColumns(table)).map((c) => {
      const type = c.enumValues ? "text" : c.getSQLType();
      return '"' + c.name + '" ' + type + (c.name === "id" ? " primary key default gen_random_uuid()" : "");
    });
    await pg.exec("create table " + getTableName(table) + " (" + cols.join(",") + ")");
  }
  await pg.exec("alter table designer_invoices alter column status set default 'submitted'");
  mock("../src/db", { dbEnabled: () => true, getDb: () => db });
  let notifications = 0;
  mock("../src/lib/discord", { postInvoiceToDiscord: async () => { notifications++; return {}; } });
  process.env.DESIGNER_INVOICE_TOKEN = "test";
  const billing = require("../src/lib/designer-invoices");
  const route = require("../src/app/api/designer/invoice/[token]/route");

  const [shop] = await db.insert(orders).values({ type: "shop", reference: "SHOP", status: "paid" }).returning();
  await db.insert(orderItems).values({ orderId: shop.id, name: "Polo", quantity: 3 });
  const onlyShop = await billing.getBillableOrders();
  assert.deepEqual(onlyShop.map((o) => [o.teamOrderId, o.pieces]), [[shop.id, 3]]);

  const [team] = await db.insert(teamOrders).values({
    teamName: "Demo", reference: "TO-DEMO", status: "in_production", jerseyStyle: "Polo",
    depositPaidAt: new Date("2026-01-01"), designerSettledAt: new Date("2026-01-03"),
  }).returning();
  const add = (date, quantity) => db.insert(teamOrderRoster).values({
    teamOrderId: team.id, quantity, size: "Medium", createdAt: new Date(date),
  });
  const findJob = async () => (await billing.getBillableOrders()).find((o) => o.teamOrderId === team.id);
  await add("2026-01-02", 5);
  assert.equal(await findJob(), undefined);
  await add("2026-01-04", 2);
  const job = await findJob();
  assert.equal(job.pieces - job.billedPieces, 2);
  const input = (qty) => ({ lines: [
    { teamOrderId: team.id, team: team.teamName, garment: "Polo", qty, unitCents: 1400 },
  ], dutyCents: 0 });
  const original = await billing.createDesignerInvoice(input(2));
  assert.equal(original.lines[0].ourQty, 2);
  assert.equal((await billing.getInvoicePaymentReview(original)).canPay, true);
  assert.equal(await findJob(), undefined);

  const edit = await billing.updateDesignerInvoice(original.id, input(2));
  assert.equal(edit.lines[0].ourQty, 2);
  assert.equal((await billing.getInvoicePaymentReview(edit)).canPay, true);
  const tooMany = await billing.updateDesignerInvoice(original.id, input(7));
  assert.equal(tooMany.lines[0].ourQty, 2);
  assert.equal((await billing.getInvoicePaymentReview(tooMany)).canPay, false);
  await billing.updateDesignerInvoice(original.id, input(2));
  await add("2026-01-05", 1);
  const next = await billing.createDesignerInvoice(input(1));
  assert.equal(next.lines[0].ourQty, 1);
  assert.equal((await billing.getInvoicePaymentReview(next)).canPay, true);

  for (const method of ["POST", "PATCH"]) {
    const response = await route[method](new Request("http://localhost", { method,
      body: JSON.stringify({ invoiceId: original.id, lines: Array(101).fill(input(1).lines[0]) }),
    }), { params: Promise.resolve({ token: "test" }) });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /100 lines/);
  }
  assert.equal(notifications, 0);
  assert.equal((await db.select().from(designerInvoices)).length, 2);
  const [unchanged] = await db.select().from(designerInvoices).where(eq(designerInvoices.id, original.id));
  assert.equal(unchanged.totalCents, 2800);
  await billing.settleOneBillable(shop.id, "order");
  assert.equal((await findJob()), undefined);
  assert(!(await billing.getBillableOrders()).some((o) => o.teamOrderId === shop.id));
  const staleStoreInvoice = await billing.createDesignerInvoice({
    lines: [{ teamOrderId: shop.id, team: "Shop", garment: "Polo", qty: 3, unitCents: 1400 }], dutyCents: 0,
  });
  assert.equal(staleStoreInvoice.lines[0].ourQty, 0);
  assert.equal((await billing.getInvoicePaymentReview(staleStoreInvoice)).canPay, false);
  console.log("PASS independent shop billing, direct settlement, add-ons, edit checks, and oversized create/edit rejection");
}

const pg = new PGlite();
run(pg).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pg.close());

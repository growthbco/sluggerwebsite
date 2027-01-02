import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import { eq } from "drizzle-orm";
import * as schema from "../src/db/schema";
import { rushFeeCentsForPieces } from "../src/lib/rush-pricing";
import * as pricing from "../src/lib/team-order-pricing";
import { buildCustomerOrderSpec } from "../src/lib/order-spec";
import * as shipping from "../src/lib/team-order-shipping";
import * as tax from "../src/lib/pricing";
import * as orderItems from "../src/lib/order-items";
import * as jersey from "../src/lib/design-jersey";
import * as approvedDesigns from "../src/lib/approved-design-options";
import * as names from "../src/lib/name-placement";
import * as garment from "../src/lib/garment-price-guard";
import * as validation from "../src/lib/roster-validation";
import * as discordShipping from "../src/lib/team-order-discord-shipping";
import * as destination from "../src/lib/team-invoice-destination";
import * as rushPricing from "../src/lib/rush-pricing";
import { loadModule } from "./load-module";

test("rush fee cutoff is 50 billable pieces, not players or setup fees", () => {
  for (const [pieces, fee] of [[0, 0], [1, 10000], [49, 10000], [50, 15000], [99, 15000]]) {
    assert.equal(rushFeeCentsForPieces(pieces), fee);
    const quote = pricing.computeTeamOrderQuote({ items: ["jersey"], rushShipping: true, customJerseyCents: 2500 },
      pieces ? [{ sizes: { jersey: "Large" }, quantity: pieces }] : []);
    assert.equal(quote.rushFeeCents, fee);
    assert.equal(quote.totalCents, pieces * 2500 + fee);
  }
  const mixed = pricing.computeTeamOrderQuote({ items: ["jersey", "shorts"], rushShipping: true },
    [{ sizes: { jersey: "Large", shorts: "Medium" }, quantity: 25 }]);
  assert.equal(mixed.pieces, 50);
  assert.equal(mixed.rushFeeCents, 15000);
  const hats = pricing.computeTeamOrderQuote({ items: ["fitted_hat"], rushShipping: true },
    [{ sizes: { fitted_hat: "L/XL" }, quantity: 49 }]);
  assert.equal(hats.pieces, 49, "embroidery setup is not a garment");
  assert.equal(hats.rushFeeCents, 10000);
  const addon = pricing.computeTeamOrderQuote({ items: ["jersey"], rushShipping: true },
    [{ size: "Large", quantity: 49 }, { size: "Large", filledBy: "addon", quantity: 10 }]);
  assert.equal(addon.rushFeeCents, 10000, "separately paid add-ons are not charged twice");
  const standard = pricing.computeTeamOrderQuote({ items: ["jersey"], rushShipping: false }, [{ size: "Large", quantity: 50 }]);
  assert.equal(standard.rushFeeCents, 0);
  const spec = buildCustomerOrderSpec({ teamName: "Test", items: ["jersey", "shorts"], rushShipping: true }, [], null, mixed);
  assert.equal(spec.rushFeeCents, 15000);
  assert.match(spec.productionWindow, /\$150/);
  assert.equal(spec.merchandiseSubtotalCents, mixed.totalCents);
});

const jerseyOrder = {
  teamName: "Synthetic team", sport: "Baseball", jerseyStyle: "Crew neck", jerseyMaterial: "mesh",
  items: ["jersey"], whiteLabel: false, localPickup: false, requiresNames: true,
  approvedDesignUrl: "https://test.invalid/approved.png",
};
const jerseyRoster = (quantity: number) => Array.from({ length: quantity }, (_, i) => ({
  id: "player-" + i, playerName: "Player " + (i + 1), playerNumber: String(i + 1),
  sizes: { jersey: "Large" }, quantity: 1,
}));

async function fixture() {
  const pg = new PGlite();
  const columns = getTableConfig(schema.teamOrders).columns;
  await pg.exec(`CREATE TABLE team_orders (${columns.map((column) =>
    `"${column.name}" ${column.getSQLType() === "team_order_status" ? "text" : column.getSQLType()}`
  ).join(",")})`);
  const db = drizzle(pg);
  const id = "10000000-0000-0000-0000-000000000001";
  await db.insert(schema.teamOrders).values({
    ...jerseyOrder, id, reference: "TEST", contactName: "Coach",
    contactEmail: "test@example.invalid", status: "collecting", manageToken: "valid",
    rushShipping: false, customJerseyCents: 2700, turnaroundTier: "standard",
    priorityFeeCents: 0, updatedAt: new Date("2026-09-04T20:00:00Z"),
  });
  const service = loadModule<typeof import("../src/lib/customer-production-service")>("src/lib/customer-production-service.ts", {
    "@/db": { getDb: () => db }, "@/db/schema": schema,
  });
  const read = async () => (await db.select().from(schema.teamOrders).where(eq(schema.teamOrders.id, id)))[0];
  const refreshed: string[] = [];
  const summary = { scheduleDiscordOrderSummaryRefresh: (orderId: string) => refreshed.push(orderId) };
  const route = loadModule<typeof import("../src/app/api/team-order/[token]/service/route")>("src/app/api/team-order/[token]/service/route.ts", {
    "@/db": { dbEnabled: () => true },
    "@/lib/team-orders": { getByManageToken: async (token: string) => token === "valid" ? read() : null,
      getRoster: async () => jerseyRoster(16) },
    "@/lib/discord-project-summary": summary,
    "@/lib/team-order-pricing": pricing,
    "@/lib/customer-production-service": service,
  });
  const post = async (choice: string, updatedAt?: string, token = "valid") => route.PATCH(new Request("http://test.invalid", {
    method: "PATCH", body: JSON.stringify({ service: choice, updatedAt: updatedAt ?? (await read()).updatedAt.toISOString() }),
  }), { params: Promise.resolve({ token }) });
  return { pg, db, id, post, read, service, refreshed, summary };
}

test("customer can select Rush for 16 jerseys then return to Standard without changing unit price", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.post("rush", undefined, "invalid")).status, 404);
    assert.equal((await f.post("priority")).status, 400);
    const oldDate = (await f.read()).updatedAt.toISOString();
    const response = await f.post("rush");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, rushFeeCents: 10000, totalCents: 53200 });
    assert.equal((await f.read()).rushShipping, true);
    assert.equal((await f.read()).customJerseyCents, 2700);
    assert.equal((await f.read()).shippingChargedCents, null);
    assert.equal((await f.post("standard", oldDate)).status, 409);
    const standard = await f.post("standard");
    assert.equal(standard.status, 200);
    assert.deepEqual(await standard.json(), { ok: true, rushFeeCents: 0, totalCents: 43200 });
    assert.deepEqual(f.refreshed, [f.id, f.id]);
    assert.equal((await f.read()).rushShipping, false);
  } finally { await f.pg.close(); }
});

test("submitted, invoiced, paid, priority and staff-arranged orders are locked", async () => {
  const f = await fixture();
  try {
    const baseline = await f.read();
    for (const patch of [
      { status: "submitted" as const }, { status: "quoted" as const }, { status: "cancelled" as const },
      { depositPaidAt: new Date() }, { invoicePaidAt: new Date() }, { shippedAt: new Date() }, { deliveredAt: new Date() },
      { invoiceUrl: "https://test.invalid/invoice" }, { fullInvoiceUrl: "https://test.invalid/full" },
      { balanceInvoiceUrl: "https://test.invalid/balance" }, { quotedTotalCents: 43000 },
      { turnaroundTier: "priority" }, { priorityFeeCents: 100 }, { timelineStartAt: new Date() },
      { promisedInHandAt: new Date() },
    ]) {
      await f.db.update(schema.teamOrders).set(patch).where(eq(schema.teamOrders.id, f.id));
      const blocked = await f.post("rush");
      assert.equal(blocked.status, 409, JSON.stringify(patch));
      // A locked order needs staff help. Retrying from a refreshed tab cannot unlock it.
      assert.match((await blocked.json()).error, /contact .*rush/i, JSON.stringify(patch));
      assert.deepEqual(f.refreshed, []);
      assert.equal((await f.read()).rushShipping, false);
      await f.db.update(schema.teamOrders).set(baseline).where(eq(schema.teamOrders.id, f.id));
    }
  } finally { await f.pg.close(); }
});

test("write-time guards reject an invoice or submission arriving after the draft was read", async () => {
  const f = await fixture();
  try {
    const order = await f.read();
    await f.db.update(schema.teamOrders).set({ invoiceUrl: "https://test.invalid/new" }).where(eq(schema.teamOrders.id, f.id));
    assert.equal(await f.service.saveCustomerProductionService(order, true, order.updatedAt.toISOString()), false);
    await f.db.update(schema.teamOrders).set({ invoiceUrl: null, status: "submitted" }).where(eq(schema.teamOrders.id, f.id));
    assert.equal(await f.service.saveCustomerProductionService(order, true, order.updatedAt.toISOString()), false);
    assert.equal((await f.read()).rushShipping, false);
  } finally { await f.pg.close(); }
});

test("Rush invoice charges the correct fee, requires full payment, and adds no shipping", async () => {
  const f = await fixture();
  const records: string[] = [];
  const messages: Array<{ stage: string; payUrl: string; payFullUrl?: string; shippingIncludedWithRush: boolean; shipCents: number; dueCents: number; roster: { item: string; size: string }[]; lines: pricing.QuoteLine[] }> = [];
  const prices: Array<{ unit_amount: number; product_data?: { name: string } }> = [];
  const links: Array<{ metadata: Record<string, string>; optional_items?: unknown; line_items: unknown[] }> = [];
  let quantity = 49;
  let paired = false;
  const stripe = {
    products: { create: async () => ({ id: "prod_test" }) },
    prices: { create: async (input: typeof prices[number]) => { prices.push(input); return { id: "price_" + prices.length }; } },
    paymentLinks: { create: async (input: typeof links[number]) => { links.push(input); return { id: "pl_test", url: "https://test.invalid/new", metadata: input.metadata }; } },
  };
  // Execute pricing holds and garment checks, with no CRM or supplier network access.
  const cost = loadModule<typeof import("../src/lib/designer-invoices")>("src/lib/designer-invoices.ts", {
    "@/db": {}, "@/db/schema": schema, "@/lib/order-items": orderItems,
  });
  const { invoiceRosterEntries } = loadModule<typeof import("../src/lib/team-orders")>("src/lib/team-orders.ts", {
    "@/db": {}, "@/db/schema": schema, "@/lib/order-items": orderItems, "@/lib/name-placement": names,
    "@/lib/approved-design-options": approvedDesigns, "@/lib/design-jersey": jersey,
    "@/lib/design-requests": {}, "@/lib/roster-validation": validation,
  });
  const profit = loadModule<typeof import("../src/lib/team-order-profit")>("src/lib/team-order-profit.ts", {
    "@/db": {}, "@/db/schema": schema, "@/lib/designer-invoices": cost,
    "@/lib/garment-price-guard": garment, "@/lib/order-items": orderItems,
    "@/lib/team-order-pricing": pricing, "@/lib/rush-pricing": rushPricing,
  });
  const invoice = loadModule<typeof import("../src/lib/team-order-invoicing")>("src/lib/team-order-invoicing.ts", {
    "@/db": { getDb: () => f.db }, "@/db/schema": schema,
    "@/lib/team-orders": { getRoster: async () => jerseyRoster(quantity).map(row => paired
      ? { ...row, sizes: { ...row.sizes, shorts: "Medium" } } : row), invoiceRosterEntries },
    "@/lib/roster-validation": validation,
    "@/lib/team-invoice-destination": destination,
    "@/lib/team-order-discord-shipping": discordShipping,
    "@/lib/garment-price-guard": garment,
    "@/lib/discord-project-summary": f.summary,
    "@/lib/team-order-profit": { ...profit, getRecordedProduction: async () => null, getRequestedProducts: async () => null },
    "@/lib/order-history": { recordInvoiceEmail: async (_order: unknown, stage: string, sent: boolean) => {
      assert.equal(sent, true);
      records.push(stage);
    } },
    "@/lib/team-order-pricing": pricing, "@/lib/pricing": tax,
    "@/lib/email": { emailTeamOrderInvoice: async (input: typeof messages[number]) => { messages.push(input); return true; } },
    "@/lib/stripe": { getStripe: () => stripe },
    "@/lib/customers": { getCustomer: async () => null },
    "@/lib/sms": { smsIfConsented: async () => undefined },
    "@/lib/team-order-shipping": shipping,
    "@/lib/shipping-protection": {},
    "@/lib/ship-quote": { quoteShippingCents: () => { throw new Error("Rush must never request an additional shipping quote"); } },
  });
  try {
    for (quantity of [49, 50]) {
      await f.db.update(schema.teamOrders).set({
        status: "submitted", rushShipping: true, turnaroundTier: "rush", invoiceUrl: null, fullInvoiceUrl: null, quotedTotalCents: null, depositCents: null,
        embroideryFeeWaived: true, taxExempt: true,
      }).where(eq(schema.teamOrders.id, f.id));
      const result = await invoice.sendTeamOrderInvoice({ teamOrderId: f.id, stage: "deposit", ship: "auto" });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.stage, "full");
      assert.equal(result.totalCents, quantity * 2700 + (quantity === 49 ? 10000 : 15000));
      assert.equal(result.dueCents, result.totalCents);
      assert.equal(result.shipCents, 0);
      assert.equal(links.at(-1)!.metadata.shipCents, "0");
      assert.equal(links.at(-1)!.metadata.stage, "full");
      assert.equal(links.at(-1)!.optional_items, undefined);
      assert.equal(links.at(-1)!.line_items.length, 1);
      assert.equal(prices.at(-1)!.unit_amount, result.totalCents);
      const mail = messages.at(-1)!;
      assert.equal(mail.stage, "full");
      assert.equal(mail.shippingIncludedWithRush, true);
      assert.equal(mail.shipCents, 0);
      assert.equal(mail.dueCents, result.totalCents);
      assert.equal(mail.roster.length, quantity);
      assert.ok(mail.roster.every(player => player.item === "Jersey" && player.size === "Large"));
      assert.equal(mail.payUrl, result.invoiceUrl);
      assert.equal(mail.payFullUrl, undefined);
      assert.equal(mail.lines.find(line => /Rush/.test(line.label))?.totalCents, quantity === 49 ? 10000 : 15000);
      const saved = await f.read();
      assert.equal(saved.invoiceUrl, result.invoiceUrl);
      assert.equal(saved.fullInvoiceUrl, saved.invoiceUrl);
      assert.equal(saved.quotedTotalCents, result.totalCents);
    }
    assert.equal(links.length, 2);
    assert.equal(messages.length, 2);
    assert.deepEqual(records, ["full", "full"]);
    assert.deepEqual(f.refreshed, [f.id, f.id]);

    quantity = 10;
    await f.db.update(schema.teamOrders).set({
      sport: "Basketball", jerseyStyle: jersey.REVERSIBLE_BASKETBALL_STYLE, jerseyMaterial: "reversible",
      items: ["jersey", "shorts"], customJerseyCents: null, invoiceUrl: null, fullInvoiceUrl: null,
      quotedTotalCents: null, depositCents: null, status: "submitted",
    }).where(eq(schema.teamOrders.id, f.id));
    const sendSetInvoice = () => invoice.sendTeamOrderInvoice({ teamOrderId: f.id, stage: "deposit", ship: "auto" });
    const incomplete = await sendSetInvoice();
    assert.equal(incomplete.ok, false);
    assert.equal(links.length, 2, "A missing shorts size must not generate a payment link");
    paired = true;
    const setInvoice = await sendSetInvoice();
    assert.ok(setInvoice.ok, JSON.stringify(setInvoice));
    assert.equal(setInvoice.stage, "full");
    assert.equal(setInvoice.totalCents, 95000);
    assert.equal(prices.at(-1)!.unit_amount, 95000);
    assert.equal(messages.at(-1)!.dueCents, 95000);
    assert.equal(messages.at(-1)!.shipCents, 0);
    assert.equal(links.length, 3);
    assert.equal(shipping.shouldChargeAdditionalTeamOrderShipping({ rushShipping: false, localPickup: false }), true);
    assert.equal(shipping.shouldChargeAdditionalTeamOrderShipping({ rushShipping: true, ship: "auto" }), false);
  } finally { await f.pg.close(); }
});

test("submission rejects a Rush or total changed in another tab before any write", async () => {
  const route = loadModule<typeof import("../src/app/api/team-order/[token]/submit/route")>("src/app/api/team-order/[token]/submit/route.ts", {
    "@/db": { dbEnabled: () => true, getDb: () => { throw new Error("Must reject before writes"); } },
    "@/db/schema": schema, "@/lib/team-order-invoicing": {},
    "@/lib/team-orders": {
      getByManageToken: async () => ({ ...jerseyOrder, id: "test", status: "collecting", rushShipping: true }),
      getRoster: async () => jerseyRoster(16),
      submitTeamOrder: () => assert.fail("A stale review cannot submit the roster"),
    },
    "@/lib/order-items": orderItems, "@/lib/approved-design-options": approvedDesigns,
    "@/lib/garment-price-guard": garment, "@/lib/roster-validation": validation,
    "@/lib/discord": {}, "@/lib/design-requests": {}, "@/lib/discord-project-summary": {},
    "@/lib/team-order-pricing": pricing, "@/lib/name-placement": names,
    "@/lib/order-spec": { buildCustomerOrderSpec },
  });
  for (const [rushShipping, reviewedTotalCents] of [[false, 54800], [true, 44800]]) {
    const response = await route.POST(new Request("http://test.invalid", {
      method: "POST", body: JSON.stringify({ specConfirmed: true, deliveryTermsAccepted: true, rushShipping, reviewedTotalCents }),
    }), { params: Promise.resolve({ token: "test" }) });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /price or production speed changed.*Refresh and review/);
  }
});

test("team stores reject Rush and retain normal weight-based shipping at every quantity", async () => {
  type Checkout = { line_items: Array<{ quantity: number; price_data: { unit_amount: number; product_data: { name: string } } }>; shipping_options: Array<{ shipping_rate_data: { fixed_amount: { amount: number } } }>; optional_items?: unknown };
  const sessions: Checkout[] = [];
  const route = loadModule<typeof import("../src/app/api/store/[token]/checkout/route")>("src/app/api/store/[token]/checkout/route.ts", {
    "@/db": { dbEnabled: () => true },
    "@/lib/stripe": { stripeEnabled: () => true, getStripe: () => ({ checkout: { sessions: { create: async (input: Checkout) => { sessions.push(input); return { url: "https://test.invalid/checkout" }; } } } }) },
    "@/lib/team-stores": { getStoreByHandle: async () => ({ id: "store-test", name: "Test", storeActive: true, taxExempt: true, storeItems: [
      { key: "jersey", sizes: ["Large"], label: "Jersey", priceCents: 2800, weightOz: 11 },
      { key: "shorts", sizes: ["Large"], label: "Shorts", priceCents: 2500, weightOz: 10 },
    ] }), applyFundraise: (price: number) => price, fundraisePortionCents: () => 0, shippingCentsFor: () => 1200 },
    "@/lib/pricing": tax, "@/lib/referral-cookie": { refCodeFromCookie: async () => null },
    "@/lib/attribution": { attributionFromCookie: async () => null },
    "@/lib/operational-events": { recordOperationalFailure: () => { throw new Error("Checkout unexpectedly failed"); } },
    "@/lib/shippo": { shippoEnabled: () => false },
    "@/lib/shipping-protection": { estimatedPostageFromChargedShipping: () => 0, shippingProtectionCents: () => 0, createShippingProtectionPrice: async () => null },
  });
  const post = (rush: boolean, items: Array<{ key: string; quantity: number }>) => route.POST(new Request("http://test.invalid", {
    method: "POST", body: JSON.stringify({ rush, shipZip: "33139", items: items.map((item) => ({ ...item, size: "Large" })) }),
  }), { params: Promise.resolve({ token: "test" }) });
  for (const count of [49, 50]) {
    const rejected = await post(true, [{ key: "jersey", quantity: count }]);
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /only for full team orders/);
    assert.equal(sessions.length, count === 49 ? 0 : 1);
    assert.equal((await post(false, [{ key: "jersey", quantity: count }])).status, 200);
    const session = sessions.at(-1)!;
    assert.equal(session.line_items.length, 1);
    assert.equal(session.line_items[0].price_data.unit_amount, 2800);
    assert.equal(session.line_items[0].quantity, count);
    assert.equal(session.shipping_options[0].shipping_rate_data.fixed_amount.amount, 1200);
    assert.equal(session.optional_items, undefined);
  }
  assert.equal((await post(false, [{ key: "jersey", quantity: 25 }, { key: "shorts", quantity: 25 }])).status, 200);
  assert.equal(sessions.at(-1)!.line_items.length, 2);
  assert.equal(sessions.at(-1)!.shipping_options[0].shipping_rate_data.fixed_amount.amount, 1200);
});

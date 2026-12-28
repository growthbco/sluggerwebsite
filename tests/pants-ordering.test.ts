import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module";
import { formatOrderSize, formatSize, sizesFor, sizeBreakdown, sizeFieldsForItems } from "../src/lib/order-items";
import { rosterRowIssue } from "../src/lib/roster-validation";
import * as validation from "../src/lib/roster-validation";
import { spreadsheetRows } from "../src/lib/roster-spreadsheet";
import { priceAddonRows, type AddonRow, type AddonRowInput } from "../src/lib/team-order-addons";
import { designerRosterSections } from "../src/lib/discord-roster-format";
import { parseStoreLine } from "../src/lib/store-print-file";
import { diffPrintFileVsRoster } from "../src/lib/print-file-verifier";

const items = ["knickers", "long_pants"];
const order = { id: "test", reference: "TEST", status: "submitted", items, sport: "Baseball" };

for (const key of items) {
  test(key + " order options round-trip through import, roster, add-on pricing and factory breakdown", async () => {
    const sizes = sizesFor(key);
    const labels = sizes.map(size => formatOrderSize(key, size));
    assert.deepEqual(labels.slice(0, 2), ["Youth XXS (3T–4T)", "Youth XS (4–5)"]);
    const csv = "Name,Size\n" + labels.map(label => "Test," + label).join("\n");
    const { rows } = await spreadsheetRows(new File([csv], "test.csv"), sizeFieldsForItems([key]));
    assert.deepEqual(rows.map(r => r.sizes[key]), sizes);
    for (const row of rows) assert.equal(rosterRowIssue(row, items, "Softball", []), null);
    const batch = priceAddonRows(order, sizes.map(size => ({ key, size })));
    assert.equal(batch.totalCents, 4000 * sizes.length);
    assert.deepEqual(batch.rows.map(row => row.size), sizes);
    assert.deepEqual(sizeBreakdown(rows, items)[0].parts.map(part => part.size), sizes.map(formatSize));
    const section = designerRosterSections({ items, roster: rows }).sections[0];
    assert.equal(section.key, key);
    assert.equal(section.total, sizes.length);
    assert.deepEqual(section.rows.map(row => row.size), sizes.map(formatSize));
  });
}

test("outdated knicker, missing, or ambiguous sizes cannot be billed as another size", () => {
  for (const size of ["3X-Large", "4X-Large", "5X-Large", "3XL", "", undefined]) {
    assert.ok(rosterRowIssue({ sizes: { knickers: size ?? "" } }, items, "Baseball", []));
    assert.ok(priceAddonRows(order, [{ key: "knickers", size }]).error);
  }
  assert.ok(rosterRowIssue({ size: "3X-Large" }, items, "Baseball", []));
  assert.equal(rosterRowIssue({ size: "Large" }, ["jersey"], "Baseball", []), null);
  assert.equal(priceAddonRows({ items: ["jersey"], sport: "Volleyball" },
    [{ key: "jersey", size: "Adult XS" }]).rows[0].size, "Adult XS");
  assert.equal(priceAddonRows({ items: ["belt"] }, [{ key: "belt", size: "One Size" }]).totalCents, 1500);
});

test("add-on payment route rejects the entire stale batch before writing or contacting Stripe", async () => {
  const saved: AddonRow[][] = [];
  const labels: string[] = [];
  let links = 0;
  const { POST } = loadModule<typeof import("../src/app/api/team-order/[token]/addon/route")>(
    "src/app/api/team-order/[token]/addon/route.ts", {
      "@/db": { dbEnabled: () => true }, "@/lib/team-orders": { getByManageToken: async () => order },
      "@/lib/team-stores": {}, "@/lib/pricing": { taxCents: () => 0 },
      "@/lib/team-order-addons": { priceAddonRows, setAddonSession: async () => {},
        createAddon: async (_id: string, rows: AddonRow[]) => { saved.push(rows); return { id: "fake" }; } },
      "@/lib/stripe": { stripeEnabled: () => true, getStripe: () => ({
        prices: { create: async (price: { product_data: { name: string } }) => {
          labels.push(price.product_data.name); return { id: "price" };
        } },
        paymentLinks: { create: async () => { links++; return { id: "fake", url: "https://test.invalid" }; } },
      }) },
    });
  const post = (rows: AddonRowInput[]) => POST(new Request("https://test.invalid", {
    method: "POST", body: JSON.stringify({ rows }),
  }), { params: Promise.resolve({ token: "test" }) });
  const valid = { key: "long_pants", size: "5X-Large" };
  for (const size of ["3X-Large", "4X-Large", "5X-Large", undefined]) {
    const response = await post([valid, { key: "knickers", size }]);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /item 2 \(Knickers\).*choose an available size/i);
  }
  assert.equal((await post(Array(51).fill(valid))).status, 400);
  assert.equal((await post([valid, { key: "unknown" }])).status, 400);
  assert.equal(saved.length + labels.length + links, 0);
  assert.equal((await post([valid, { key: "knickers", size: "Youth XXS" }])).status, 200);
  assert.equal(links, 1);
  assert.deepEqual(saved[0].map(row => row.size), ["5X-Large", "Youth XXS"]);
  assert.match(labels[0], /Long Pants - 5X-Large/);
  assert.match(labels[1], /Knickers - Youth XXS/);
});

test("staff edits check every changed pants size before saving any correction", async () => {
  const roster = [{ id: "1", sizes: { knickers: "Youth Small" } }, { id: "2", sizes: { long_pants: "Large" } }];
  const db = { select: () => ({ from: () => ({ where: () => ({
    limit: () => [order], orderBy: () => roster,
  }) }) }) };
  const orders = loadModule<typeof import("../src/lib/team-orders")>("src/lib/team-orders.ts", {
    "@/lib/approved-design-options": {}, "@/lib/design-jersey": {}, "@/lib/design-requests": {},
    "@/lib/name-placement": {}, "@/lib/order-items": {}, "@/lib/roster-validation": validation,
    "@/db": { getDb: () => db }, "@/db/schema": { teamOrders: {}, teamOrderRoster: {} },
    "drizzle-orm": { eq: () => true, asc: () => true },
  });
  await assert.rejects(orders.updateRosterRowsBulkAndNotify("test", [
    { rowId: "1", patch: { sizes: { knickers: "Youth XXS" } } },
    { rowId: "2", patch: { sizes: { knickers: "3X-Large" } } },
  ]), /current knicker size/);
  assert.equal(roster[0].sizes.knickers, "Youth Small");
});

test("youth print labels are distinct from each other and adult XS", () => {
  for (const [size, code] of [["Youth XXS", "YXXS"], ["Youth XXS", "Y2XS"], ["Youth XS", "YXS"]]) {
    const entry = { name: "LEE", number: "7", size };
    assert.equal(parseStoreLine("Pants - " + size + " - LEE - #7")?.size, size);
    assert.ok(diffPrintFileVsRoster([{ ...entry, size: code }], [entry]).ok);
    assert.ok(!diffPrintFileVsRoster([{ ...entry, size: "XS" }], [entry]).ok);
  }
});

test("copying a previous roster requires correction of a retired knicker size, leaving the source alone", async () => {
  const saved = { sizes: { knickers: "3X-Large" } };
  const contactEmail = "test@example.com";
  const input = { reorderId: "11111111-1111-4111-8111-111111111111", confirmReorder: true, copyRoster: true,
    teamName: "Test", contactName: "Test", contactEmail, sport: "Baseball", items: ["knickers"],
    productionStartDate: "2027-01-02", serviceLevel: "standard", requestedInHandDate: "2027-01-25",
    customerDatePromised: false };
  const service = loadModule<typeof import("../src/lib/manual-team-orders")>("src/lib/manual-team-orders.ts", {
    "@/db": {}, "@/db/schema": {}, "@/lib/garment-price-guard": {}, "@/lib/delivery-timeline": {},
    "@/lib/email": {}, "@/lib/roster-validation": validation,
    "@/lib/team-orders": {
      getById: async () => ({ id: input.reorderId, status: "shipped", contactEmail }),
      getRoster: async () => [saved], createTeamOrder: () => assert.fail("Must not create an incorrect order"),
    },
  });
  const result = await service.createManualTeamOrder(input);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /Row 1.*current knicker size/);
  assert.deepEqual(saved, { sizes: { knickers: "3X-Large" } });
});

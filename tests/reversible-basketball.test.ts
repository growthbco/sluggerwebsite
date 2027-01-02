import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema";
import * as approvedDesigns from "../src/lib/approved-design-options";
import * as artwork from "../src/lib/artwork-review";
import * as branding from "../src/lib/branding-choice";
import * as jersey from "../src/lib/design-jersey";
import * as garment from "../src/lib/garment-price-guard";
import * as names from "../src/lib/name-placement";
import * as items from "../src/lib/order-items";
import * as validation from "../src/lib/roster-validation";
import { computeTeamOrderPricing } from "../src/lib/team-order-pricing";
import { loadModule } from "./load-module";

test("reversible basketball approval creates one Rush order and prices 10 to 14 sets correctly", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = drizzle(pg);
  for (const table of [schema.designRequests, schema.teamOrders]) {
    const { name, columns } = getTableConfig(table);
    await pg.exec(`CREATE TABLE ${name} (${columns.map(c =>
      `"${c.name}" ${c.name === "status" ? "text" : c.getSQLType()}`).join(",")})`);
  }
  const proof = "https://test.invalid/reversible-set.png";
  const token = "basketball-test";
  const jerseyStyle = "Reversible basketball V-neck";
  const id = "10000000-0000-0000-0000-000000000001";
  await db.insert(schema.designRequests).values({
    id, reference: "DR-TEST", teamName: "Fixture", sport: "Basketball",
    contactName: "Coach", contactEmail: "coach@example.invalid",
    jerseyStyle, productTypes: ["Jersey / Shirt", "Shorts"], rush: true, whiteLabel: false,
    status: "proof_sent", statusToken: token, proofImages: [proof], proofReviewUrls: [proof],
    proofLabels: { [proof]: "One reversible jersey + one pair of shorts" },
  });

  // Exercise the real approval write and provisioning logic against the same
  // in-memory database. No image generation or Discord network access.
  const shared = {
    "@/db": { getDb: () => db, dbEnabled: () => true }, "@/db/schema": schema,
    "@/lib/artwork-review": artwork, "@/lib/approved-design-options": approvedDesigns,
    "@/lib/branding-choice": branding, "@/lib/garment-price-guard": garment,
  };
  const designs = loadModule<typeof import("../src/lib/design-requests")>("src/lib/design-requests.ts", {
    ...shared, "@/lib/proof-follow-up-policy": {}, "@/lib/design-revision-limits": {},
    "@/lib/design-revision-locks": {}, "@/lib/ai-concept-handoff": {},
  });
  const orders = loadModule<typeof import("../src/lib/team-orders")>("src/lib/team-orders.ts", {
    ...shared, "@/lib/design-requests": designs, "@/lib/design-jersey": jersey,
    "@/lib/name-placement": names, "@/lib/order-items": items, "@/lib/roster-validation": validation,
  });
  let notices = 0;
  const { POST } = loadModule<typeof import("../src/app/api/design-request/[token]/approve/route")>(
    "src/app/api/design-request/[token]/approve/route.ts", {
      ...shared, "@/lib/design-requests": designs, "@/lib/team-orders": orders,
      "@/lib/design-lab-assets": { hasAssetSheets: () => true },
      "@/lib/slugger-proof": {}, "@vercel/functions": {},
      "@/lib/discord": { postDesignThreadUpdate: async () => { notices++; } },
      "@/lib/discord-project-summary": { scheduleDiscordThreadSummaryRefresh: () => {} },
    });
  const approve = async (expectedStatus = 200) => {
    const response = await POST(new Request(`https://test.invalid/api/design-request/${token}/approve`, {
      method: "POST", body: JSON.stringify({
        approvedUrls: [proof], whiteLabel: false, brandingConsentVersion: branding.BRANDING_CONSENT_VERSION,
      }),
    }), { params: Promise.resolve({ token }) });
    const body = await response.json();
    assert.equal(response.status, expectedStatus, JSON.stringify(body));
    return body;
  };

  // A partial intake must not turn into a discounted jersey-only order.
  await db.update(schema.designRequests).set({ productTypes: ["Jersey / Shirt"] });
  assert.equal((await approve(409)).code, "GARMENT_REVIEW_REQUIRED");
  assert.equal((await designs.getByStatusToken(token))?.status, "proof_sent");
  assert.equal(await orders.getByDesignRequestId(id), null);
  await db.update(schema.designRequests).set({ productTypes: ["Jersey / Shirt", "Shorts"] });
  assert.deepEqual(await approve(), { ok: true });
  const order = await orders.getByDesignRequestId(id);
  assert.ok(order);
  assert.equal(order.status, "collecting");
  assert.equal(order.approvedDesignUrl, proof);
  assert.equal(order.jerseyStyle, jerseyStyle);
  assert.equal(order.jerseyMaterial, "reversible");
  assert.deepEqual(order.items, ["jersey", "shorts"]);
  assert.equal(order.rushShipping, true);
  assert.equal(garment.garmentPriceIssue(order), null);
  assert.ok(garment.garmentPriceIssue({ ...order, jerseyMaterial: "mesh" }));
  assert.ok(garment.garmentPriceIssue({ ...order, sport: "Baseball" }));
  assert.ok(jersey.approvedJerseyIssue(jerseyStyle, { items: ["jersey"], jerseyStyle }));

  assert.deepEqual(await approve(), { ok: true, alreadyApproved: true });
  const approved = await designs.getByStatusToken(token);
  assert.ok(approved);
  assert.equal(approved.status, "approved");
  assert.deepEqual(approved.approvedDesignUrls, [proof]);
  assert.equal((await orders.provisionTeamOrderForApprovedDesign(approved))?.id, order.id);
  assert.deepEqual(await db.select({ id: schema.teamOrders.id }).from(schema.teamOrders), [{ id: order.id }]);
  assert.equal(notices, 1);

  for (const [count, totalCents] of [[10, 95000], [11, 103500], [12, 112000], [13, 120500], [14, 129000]]) {
    const roster = Array.from({ length: count }, () => ({ sizes: { jersey: "Large", shorts: "Medium" } }));
    const { quote, products, unmatched } = computeTeamOrderPricing(order, roster);
    assert.deepEqual(unmatched, []);
    assert.deepEqual(products.map(p => [p.key, p.quantity, p.unitPriceCents]), [
      ["jersey", count, 6000], ["shorts", count, 2500],
    ]);
    assert.equal(quote.pieces, count * 2);
    assert.equal(quote.rushFeeCents, 10000);
    assert.equal(quote.totalCents, totalCents);
  }
});

test("basketball sets require paired sizes and cannot silently become a regular V-neck", () => {
  const style = jersey.REVERSIBLE_BASKETBALL_STYLE;
  const pair = { items: ["jersey", "shorts"], jerseyStyle: style, sport: "Basketball" };
  assert.equal(jersey.approvedJerseyIssue(style, pair), null);
  assert.ok(jersey.approvedJerseyIssue(style, { ...pair, jerseyStyle: "V-neck" }));
  assert.ok(jersey.approvedJerseyIssue(style, { ...pair, jerseyMaterial: "mesh" }));
  assert.deepEqual(items.jerseyMaterialsFor(style, "Basketball").map(m => m.key), ["reversible"]);
  assert.deepEqual(items.jerseyMaterialsFor("V-neck", "Basketball").map(m => m.key), ["mesh", "dry-fit"]);
  const partial = { sizes: { jersey: "Youth Large" } };
  const full = { sizes: { jersey: "Youth Large", shorts: "Medium" } };
  assert.equal(validation.rosterRowIssue(full, pair.items, pair.sport, [], style), null);
  assert.ok(validation.rosterRowIssue(partial, pair.items, pair.sport, [], style));
  assert.ok(validation.rosterRowIssue({ sizes: { shorts: "Medium" } }, pair.items, pair.sport, [], style));
  assert.ok(validation.rosterRowIssue({ size: "Large" }, pair.items, pair.sport, [], style));
  assert.equal(validation.rosterRowIssue(partial, pair.items, pair.sport, [], "V-neck"), null);
  assert.equal(computeTeamOrderPricing(pair, [full]).quote.totalCents, 8500);
  assert.equal(computeTeamOrderPricing({ ...pair, jerseyStyle: "V-neck", jerseyMaterial: "mesh" }, [full]).quote.totalCents, 5500);
});

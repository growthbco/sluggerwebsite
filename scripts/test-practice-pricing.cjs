// Run offline with node --require tsx/cjs scripts/test-practice-pricing.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { PRICE_LIST, PRACTICE_JERSEY_PRICE } = require("../src/lib/pricing");
const { STORE_ITEM_PRESETS } = require("../src/lib/team-stores");
const { SPORT_PAGES } = require("../src/lib/sport-pages");
const { computeTeamOrderQuote, itemPriceCents, EMBROIDERY_FEE_CENTS } = require("../src/lib/team-order-pricing");
const { priceAddonRows } = require("../src/lib/team-order-addons");

const key = "practice_jersey";
const practice = PRICE_LIST.flatMap(group => group.rows).find(row => row.item === "Dry-Fit Practice Jersey");
assert.equal(practice.priceCents, 2500);
assert.equal(PRACTICE_JERSEY_PRICE, "$25");
assert.equal(STORE_ITEM_PRESETS.find(item => item.key === key).priceCents, 2500);
for (const page of SPORT_PAGES) {
  for (const row of page.pricing || []) {
    if (/^practice jerseys|^dry-fit (club )?shirts/i.test(row.label)) assert.equal(row.cents, 2500, page.slug);
  }
}
assert.equal(itemPriceCents(key), 2500);
const quote = computeTeamOrderQuote({ items: [key, "jacket"] }, [
  { sizes: { practice_jersey: "Youth Large", jacket: "Youth Large" }, quantity: 13 },
  { sizes: { practice_jersey: "X-Large", jacket: "X-Large" }, quantity: 4 },
]);
assert.equal(quote.pieces, 34);
assert.equal(quote.lines.find(line => line.label === "Practice Jersey").totalCents, 42500);
assert.equal(quote.totalCents, 127500);
assert.equal(priceAddonRows({ items: [key] }, [{ key, size: "Large", quantity: 2 }]).totalCents, 5000);
assert.equal(itemPriceCents("jersey", "Standard Crew Neck", false, "Dry-Fit"), 2800);
assert.equal(EMBROIDERY_FEE_CENTS, 2000);
console.log("Practice pricing verified across retail, sports, store presets, roster quotes and add-ons.");

const { itemKeysFromDesignProducts } = require("../src/lib/order-items");
assert.deepEqual(itemKeysFromDesignProducts(["Hooded cage jacket", "Sublimated practice jersey"]), ["jacket", key]);
assert.deepEqual(itemKeysFromDesignProducts(["Practice shirt", "Jersey / Shirt"]), [key, "jersey"]);
assert.deepEqual(itemKeysFromDesignProducts(["Dry-fit game jersey"]), ["jersey"]);

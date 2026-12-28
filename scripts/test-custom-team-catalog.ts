// Run with node --import tsx scripts/test-custom-team-catalog.ts. No live orders or payments.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { teamJerseys, findTeamJersey } from "@/lib/custom-team-catalog";
import { garmentPriceIssue } from "@/lib/garment-price-guard";
import { itemsForDesignRequest } from "@/lib/team-orders";
import { fabricFor } from "@/lib/order-items";
import { computeTeamOrderQuote, itemPriceCents } from "@/lib/team-order-pricing";
import { SPORT_PAGES } from "@/lib/sport-pages";
import { BUNDLES } from "@/lib/pricing";
import { GET } from "@/app/feeds/team-orders.csv/route";

async function checkCatalog() {
  const expected = new Map([
    ["baseball-crew-neck", 2800], ["baseball-v-neck", 3000], ["baseball-full-button", 3500],
    ["softball-crew-neck", 2800], ["softball-v-neck", 3000], ["bowling-camp-collar", 4200],
    ["soccer-crew-neck", 2800], ["bowling-crew-neck", 2800],
    ["football-regular-fit", 3500], ["football-over-pads", 4500],
    ["flag-football-sleeveless", 2800], ["hockey-jerseys", 5500],
  ]);
  assert.equal(teamJerseys.length, expected.size);
  assert.equal(new Set(teamJerseys.map((p) => p.image)).size, expected.size);
  assert.equal(findTeamJersey("custom-hype-chain"), undefined);
  assert.equal(findTeamJersey(["baseball-crew-neck"]), undefined);
  const response = GET();
  assert.match(response.headers.get("Content-Type") ?? "", /text\/csv/);
  const csv = await response.text();
  assert.doesNotMatch(csv, /\/product\/|\/store\/|\/admin\/|\/design\?|\/generated\/|\/mockups\//);
  assert.equal(csv.trimEnd().split("\r\n").length, expected.size + 1);
  for (const p of teamJerseys) {
    assert.equal(p.unitCents, expected.get(p.slug), p.slug);
    expected.delete(p.slug);
    assert.equal(p.minimum, 6);
    assert.equal(p.minimumCents, p.unitCents * p.minimum);
    assert.ok(SPORT_PAGES.some((sport) => sport.sport === p.sport && "/" + sport.slug === p.sportPath));
    assert.ok(existsSync("public" + p.image), p.image);
    const row = csv.split("\r\n").find((line) => line.includes(p.path));
    assert.ok(row?.includes(p.image) && row.includes((p.minimumCents / 100).toFixed(2) + " USD"));
    const productTypes = ["Jersey / Shirt"];
    assert.equal(garmentPriceIssue({ items: productTypes, jerseyStyle: p.style, sport: p.sport }, false), null);
    const items = itemsForDesignRequest({ productTypes, sport: p.sport, jerseyStyle: p.style });
    assert.deepEqual(items, [p.itemKey]);
    const order = { items, sport: p.sport, jerseyStyle: p.style, jerseyMaterial: fabricFor(p.style, p.sport) };
    assert.equal(garmentPriceIssue(order), null, p.slug);
    for (const count of [6, 7, 14, 25, 50]) {
      const quote = computeTeamOrderQuote(order, [
        { sizes: { [p.itemKey]: "Youth Small" }, quantity: 2 },
        { sizes: { [p.itemKey]: "Medium" }, quantity: count - 2 },
      ]);
      assert.equal(quote.totalCents, p.unitCents * count, p.slug);
      assert.equal(quote.pieces, count);
    }
  }
  assert.equal(expected.size, 0);
  const baseball = SPORT_PAGES.find((p) => p.sport === "Baseball");
  assert.ok(baseball);
  assert.doesNotMatch(JSON.stringify(baseball), /bundle|\$93\b|\$89\b|\$129\b/i);
  assert.deepEqual(BUNDLES.map((b) => b.priceCents), [8900, 9300, 12900]);
  const pants = itemPriceCents("long_pants"), hat = itemPriceCents("snapback_hat");
  const shirt = itemPriceCents("jersey", "Crew neck");
  assert.deepEqual(BUNDLES.map((b) => b.compareAtCents),
    [shirt + pants + hat, 2 * shirt + pants, 2 * shirt + pants + hat + itemPriceCents("socks")]);
  console.log("PASS: custom-only feed, 12 photos, 12 intake and material checks, 60 mixed-size quotes, baseball and softball pricing");
}
void checkCatalog();

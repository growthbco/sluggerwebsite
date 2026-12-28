// Offline. Run with node --import tsx scripts/test-team-sports-pricing.ts
import assert from "node:assert/strict";
import { garmentPriceIssue } from "../src/lib/garment-price-guard";
import { fabricFor, jerseyMaterialsFor, resolveJerseyMaterial } from "../src/lib/order-items";
import { computeTeamOrderQuote, itemPriceCents, JERSEY_STYLES } from "../src/lib/team-order-pricing";

const roster = [{ sizes: { jersey: "Medium" }, quantity: 6 }];
for (const [jerseyStyle, price] of [["Football (Regular Fit)", 3500], ["Football (Over Pads)", 4500]] as const) {
  const design = { items: ["Jersey / Shirt"], sport: "Football", jerseyStyle };
  assert.ok(JERSEY_STYLES.includes(jerseyStyle));
  assert.equal(garmentPriceIssue(design, false), null);
  for (const sport of ["Bowling", "Ice Hockey", "Flag Football"]) {
    assert.ok(garmentPriceIssue({ ...design, sport }, false));
  }
  const order = { ...design, items: ["jersey"], jerseyMaterial: fabricFor(jerseyStyle, design.sport) };
  assert.equal(garmentPriceIssue(order), null);
  assert.ok(garmentPriceIssue({ ...order, jerseyMaterial: "microfiber" }));
  assert.ok(garmentPriceIssue({ ...order, items: ["flag_football_jersey"] }));
  assert.equal(itemPriceCents("jersey", jerseyStyle, true), price);
  assert.equal(computeTeamOrderQuote(order, roster).totalCents, 6 * price);
  assert.equal(computeTeamOrderQuote({ ...order, customJerseyCents: 3300 }, roster).totalCents, 6 * 3300);
}
assert.ok(garmentPriceIssue({ sport: "Football", items: ["Jersey / Shirt"] }, false));
for (const [sport, jerseyStyle, key, price] of [
  ["Ice Hockey", "Hockey Jersey", "hockey_jersey", 5500],
  ["Flag Football", "Flag Football Jersey", "flag_football_jersey", 2800],
] as const) {
  const design = { sport, jerseyStyle, items: ["Jersey / Shirt"] };
  assert.equal(garmentPriceIssue(design, false), null);
  assert.ok(garmentPriceIssue({ ...design, sport: "Football" }, false));
  assert.ok(garmentPriceIssue({ ...design, sport: "" }, false));
  assert.ok(garmentPriceIssue({ ...design, items: ["jersey"], jerseyMaterial: "mesh" }));
  assert.equal(garmentPriceIssue({ ...design, items: [key] }), null);
  const quote = computeTeamOrderQuote({ items: [key] }, [{ sizes: { [key]: "Medium" } }]);
  assert.equal(quote.totalCents, price);
}
for (const [jerseyStyle, price, fabrics] of [
  ["Crew neck", 2800, ["dry-fit", "mesh"]],
  ["Standard Crew Neck", 2800, ["dry-fit", "mesh"]],
  ["V-neck", 3000, ["dry-fit", "mesh"]],
  ["Bowling Shirt (Camp Collar)", 4200, ["microfiber"]],
  ["Full Button", 4200, ["microfiber"]],
  ["Two-button", 3200, ["polyester"]],
  ["Quarter-zip", 4000, ["polyester"]],
] as const) {
  const options = jerseyMaterialsFor(jerseyStyle, "Bowling").map(option => option.key).sort();
  assert.deepEqual(options, fabrics);
  for (const jerseyMaterial of fabrics) {
    const order = { items: ["jersey"], sport: "Bowling", jerseyStyle, jerseyMaterial };
    assert.equal(resolveJerseyMaterial(jerseyMaterial, jerseyStyle, "Bowling"), jerseyMaterial);
    assert.equal(garmentPriceIssue(order), null);
    assert.equal(computeTeamOrderQuote(order, roster).totalCents, 6 * price);
  }
}
assert.equal(fabricFor("Full Button", "Baseball"), "polyester");
assert.equal(itemPriceCents("jersey", "Full Button", false, "polyester"), 3500);
assert.equal(itemPriceCents("shorts"), 2500);
assert.equal(itemPriceCents("shorts", null, false, null, ["jersey", "shorts"]), 2500);
assert.equal(itemPriceCents("shorts", null, false, null, ["flag_football_jersey", "shorts"]), 2800);
const flagKit = computeTeamOrderQuote({ items: ["flag_football_jersey", "shorts"] }, [
  { sizes: { flag_football_jersey: "M", shorts: "S" }, quantity: 6 },
  { sizes: { flag_football_jersey: "L" } },
  { sizes: { shorts: "S" }, filledBy: "addon" },
]);
assert.deepEqual(flagKit.lines.map(line => [line.quantity, line.unitPriceCents]), [[7, 2800], [6, 2800]]);
assert.equal(flagKit.totalCents, 36400);
console.log("Passed football, hockey, and bowling price and garment checks.");

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sitemap from "../src/app/sitemap";
import Christmas from "../src/app/christmas-jerseys/page";
import { homepageHtml, seasonalRequests } from "./seasonal-ui";
import { CHRISTMAS_DESIGNS, christmasDesignUrl, resolveChristmasConcept, withChristmasContext } from "../src/lib/christmas-designs";
import { resolveHalloweenConcept, withHalloweenContext } from "../src/lib/halloween-designs";
import { jerseyPriceCents } from "../src/lib/team-order-pricing";

test("Christmas examples round-trip into the designer brief without changing ordinary or Halloween requests", () => {
  for (const concept of ["christmas-crewneck", "christmas-long-sleeve", "original"] as const) {
    const url = new URL(christmasDesignUrl(concept), "https://test.invalid");
    assert.equal(resolveChristmasConcept(url.searchParams.get("campaign"), url.searchParams.get("concept")), concept);
    assert.equal(resolveHalloweenConcept("christmas", concept), undefined);
    const design = CHRISTMAS_DESIGNS[concept];
    const brief = withChristmasContext(concept, withHalloweenContext(undefined, "Blue and silver. Event December 12."));
    assert.ok(brief.includes(design.title));
    assert.ok(brief.includes("Event December 12."));
    if (design.reference) {
      assert.ok(existsSync(`public${design.reference}`));
      assert.ok(brief.includes(`https://sluggerathletics.com${design.reference}`));
    }
  }
  for (const bad of ["__proto__", "constructor", "", ["original"], "https://bad.invalid/x"]) assert.equal(resolveChristmasConcept("christmas", bad), undefined);
  assert.equal(resolveChristmasConcept("halloween", "original"), undefined);
  assert.equal(withChristmasContext(undefined, "Ordinary request"), "Ordinary request");
  assert.equal(withChristmasContext(undefined, withHalloweenContext("original", "Orange")), withHalloweenContext("original", "Orange"));
});

test("customers can find both seasonal pages, see jersey prices and submit the selected Christmas brief", (t) => {
  const home = homepageHtml();
  const paths = sitemap().map(entry => new URL(entry.url).pathname);
  for (const path of ["/christmas-jerseys", "/halloween-jerseys"]) {
    assert.ok(home.includes('href="' + path + '"'), "Missing homepage link to " + path);
    assert.ok(paths.includes(path), "Missing sitemap entry for " + path);
  }
  const html = renderToStaticMarkup(createElement(Christmas));
  assert.equal(jerseyPriceCents("Standard Crew Neck"), 2800);
  assert.equal(jerseyPriceCents("Full Button"), 3500);
  assert.match(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /Short-sleeve crewneck From \$28 .*?Full-button jersey From \$35 /);
  const submit = seasonalRequests(t);
  for (const christmasConcept of ["christmas-crewneck", "christmas-long-sleeve", "original"] as const) {
    const design = CHRISTMAS_DESIGNS[christmasConcept];
    const result = submit({ christmasConcept });
    assert.ok(result.html.includes(design.title));
    assert.equal(result.body.vision, withChristmasContext(christmasConcept, design.brief));
    assert.deepEqual(result.body.productTypes, ["Jersey / Shirt"]);
  }
});

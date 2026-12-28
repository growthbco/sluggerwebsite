import { test } from "node:test";
import assert from "node:assert/strict";
import { HALLOWEEN_DESIGNS, resolveHalloweenConcept, halloweenDesignUrl, withHalloweenContext } from "../src/lib/halloween-designs";
import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as halloween from "../src/lib/halloween-designs";
import * as policy from "../src/lib/customer-policy";
import * as pricing from "../src/components/seasonal-jersey-pricing";
import { loadModule } from "./load-module";
import { seasonalRequests } from "./seasonal-ui";

test("Halloween concepts are whitelisted and carried into the existing designer brief", () => {
  for (const concept of ["neon-halloween", "mamba-halloween-black", "mamba-halloween-white", "original"] as const) {
    const url = new URL(halloweenDesignUrl(concept), "https://test.invalid");
    assert.equal(resolveHalloweenConcept(url.searchParams.get("campaign"), url.searchParams.get("concept")), concept);
    const brief = withHalloweenContext(concept, "Purple and orange. Event October 24.");
    assert.ok(brief.includes(HALLOWEEN_DESIGNS[concept].title));
    assert.ok(brief.includes("Event October 24."));
  }
  for (const value of ["__proto__", "constructor", "https://untrusted.invalid/image.png", "", ["original"]]) {
    assert.equal(resolveHalloweenConcept("halloween", value), undefined);
  }
  assert.equal(resolveHalloweenConcept("other", "original"), undefined);
  assert.equal(withHalloweenContext(undefined, "Normal request"), "Normal request");
  assert.match(withHalloweenContext("neon-halloween", "New description"), /NeonHalloweenTransparentJerseyFront.png/);
  for (const concept of ["mamba-halloween-black", "mamba-halloween-white"] as const) {
    assert.ok(withHalloweenContext(concept, "New description").includes(`Example: ${HALLOWEEN_DESIGNS[concept].reference}`));
    assert.ok(!withHalloweenContext(concept, "").includes("sluggerathletics.comhttps:"));
  }
});

test("Halloween pricing, example assets and campaign details reach the design form", (t) => {
  for (const side of ["Front", "Back"]) assert.ok(existsSync(`public/media/NeonHalloweenTransparentJersey${side}.png`));
  // Next's production image allowlist is unavailable in a standalone Node render.
  const page = loadModule<typeof import("../src/app/halloween-jerseys/page")>("src/app/halloween-jerseys/page.tsx", {
    "next/image": () => null, "@/lib/halloween-designs": halloween, "@/lib/customer-policy": policy,
    "@/components/seasonal-jersey-pricing": pricing,
  });
  const html = renderToStaticMarkup(createElement(page.default));
  assert.match(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /Short-sleeve crewneck From \$28 .*?Full-button jersey From \$35 /);
  const submit = seasonalRequests(t);
  for (const halloweenConcept of ["neon-halloween", "mamba-halloween-black", "mamba-halloween-white", "original"] as const) {
    const design = HALLOWEEN_DESIGNS[halloweenConcept];
    const result = submit({ halloweenConcept });
    assert.ok(result.html.includes(design.title));
    assert.equal(result.body.vision, withHalloweenContext(halloweenConcept, design.brief));
    assert.deepEqual(result.body.productTypes, ["Jersey / Shirt"]);
  }
});

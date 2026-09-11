import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { TeamOrderManage } from "../src/components/team-order-manage";
import { SelfEntryForm } from "../src/components/self-entry-form";
import { buildCustomerOrderSpec } from "../src/lib/order-spec";
import { computeTeamOrderQuote } from "../src/lib/team-order-pricing";
import type { NamePlacement } from "../src/lib/name-placement";

// Static rendering is read-only: no network requests, order mutations, or
// production tokens are used. Browser interaction checks cover the save path.
const router: AppRouterInstance = {
  back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {},
};
const order = { teamName: "Placement UI test", items: ["jersey"], sport: "bowling" };
const roster = [{ id: "fixture", playerName: "NICKNAME", playerNumber: "7", size: "Large", sizes: { jersey: "Large" }, notes: null }];
const spec = buildCustomerOrderSpec(order, roster, null, computeTeamOrderQuote(order, roster));

function coachHtml(namePlacement: NamePlacement | null, requiresNames = true, locked = false, submitted = false) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <TeamOrderManage token="fixture-only" teamName={order.teamName} jerseyStyle={null} jerseyMaterial={null}
        items={order.items} sport={order.sport} shareUrl="https://example.test/join/fixture"
        roster={roster} submitted={submitted} locked={locked} requiresNames={requiresNames}
        namePlacement={namePlacement} orderSpec={spec} />
    </AppRouterContext.Provider>,
  );
}

for (const placement of ["front", "back"] as const) {
  const html = coachHtml(placement);
  assert.match(html, new RegExp(`<option value="${placement}" selected="">`));
  assert.match(html, /aria-label="Name or nickname to print"/);
  assert.match(html, new RegExp(`name or nickname on the ${placement}`));
  assert.doesNotMatch(html, /Yes, names on back|Do players need a name on the back/);
}
const legacyHtml = coachHtml(null);
assert.match(legacyHtml, /<option value="legacy" disabled="" selected="">Follow approved proof \(existing order\)<\/option>/);
assert.doesNotMatch(legacyHtml, /<option value="(?:front|back)" selected="">/);
assert.match(legacyHtml, /do not assume front or back/);
assert.match(legacyHtml, /NICKNAME/);
const noneHtml = coachHtml(null, false);
assert.match(noneHtml, /<option value="none" selected="">No names<\/option>/);
assert.doesNotMatch(noneHtml, /aria-label="Name or nickname to print"/);
const paidHtml = coachHtml(null, true, true, true);
assert.doesNotMatch(paidHtml, /<select id="team-order-name-placement"/);
assert.match(paidHtml, /Follow approved proof \(existing order\)/);
assert.match(coachHtml("front", true, false, true), /<select id="team-order-name-placement"/);

for (const placement of ["none", "front", "back", null] as const) {
  const html = renderToStaticMarkup(<SelfEntryForm token="fixture-only" items={order.items}
    requiresNames={placement !== "none"} namePlacement={placement} />);
  if (placement === "none") {
    assert.doesNotMatch(html, /id="roster-print-name"/);
    assert.match(html, /No names/);
  } else {
    assert.match(html, /Name or nickname to print/);
    assert.match(html, /id="roster-print-name"/);
    assert.match(html, /leave blank for no name/);
  }
  assert.doesNotMatch(html, /Last name, or leave blank/);
}

const manageSource = readFileSync(new URL("../src/components/team-order-manage.tsx", import.meta.url), "utf8");
assert.match(manageSource, /JSON\.stringify\(\{ namePlacement: value \}\)/);
assert.match(manageSource, /reviewedNamePlacement: placementChoice/);
assert.match(manageSource, /startPlacementRefresh\(\(\) => router\.refresh\(\)\)/);
assert.match(manageSource, /disabled=\{!submitAck \|\| !deliveryAck \|\| status === "sending" \|\| placementBusy\}/);
assert.doesNotMatch(manageSource, /setNeedsNames\(/);
console.log("PASS: name-placement coach/parent rendering, legacy proof fallback, no-name fields, paid locks, nickname labels, and guarded submission wiring");

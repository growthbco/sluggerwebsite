import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildPrintFileExtractionPrompt,
  diffPrintFileVsRoster,
  type Extracted,
  type RosterEntry,
} from "../src/lib/print-file-verifier";

// Pure fixture comparisons only: no image uploads, AI requests, or DB writes.
const roster: RosterEntry[] = [{ name: "JAMISON", number: "", size: "Large" }];
const shirt = (patch: Partial<Extracted> = {}): Extracted => ({
  name: "JAMISON", number: "", size: "L", frontNumber: "",
  frontName: "JAMISON", backName: "", frontPanelVisible: true, backPanelVisible: true,
  ...patch,
});
const front = { namePlacement: "front" as const };
const back = { namePlacement: "back" as const };
const none = { namePlacement: "none" as const };
const kinds = (printed: Extracted[], expected = roster, options = front) =>
  diffPrintFileVsRoster(printed, expected, options).mismatches.map((m) => m.kind);

assert.equal(diffPrintFileVsRoster([shirt()], roster, front).ok, true, "Name-only bowling front name passes");
assert.equal(diffPrintFileVsRoster([shirt({ frontName: "", backName: "JAMISON" })], roster, back).ok, true);
assert.ok(kinds([shirt({ frontName: "", backName: "JAMISON" })]).includes("wrong_name_placement"), "Correct text on wrong side must fail");
assert.ok(kinds([shirt({ backName: "JAMISON" })]).includes("wrong_name_placement"), "Names printed on both sides must fail front-only selection");
assert.ok(kinds([shirt({ frontName: "JAMISOM" })]).includes("name_typo"));
assert.ok(kinds([shirt({ name: "", frontName: "" })]).includes("name_typo"), "Missing printed name must fail");
for (const patch of [
  { frontPanelVisible: false }, { backPanelVisible: false },
  { frontPanelVisible: undefined }, { backPanelVisible: undefined },
  { frontName: undefined }, { backName: undefined },
]) {
  assert.ok(kinds([shirt(patch)]).includes("unverified_name_placement"), "Missing/occluded/unknown side must not pass");
}
assert.equal(diffPrintFileVsRoster([{ name: "JAMISON", number: "", size: "L" }], roster, front).ok, false,
  "Legacy name-only extraction must not falsely prove front placement");

const blank = shirt({ name: "", frontName: "" });
const noneResult = diffPrintFileVsRoster([blank], roster, none);
assert.equal(noneResult.ok, true, "No-names does not expect roster identification text to print");
assert.equal(roster[0].name, "JAMISON", "QA must never erase roster names");
assert.ok(diffPrintFileVsRoster([shirt()], roster, none).mismatches.some((m) => m.kind === "unexpected_name"));
assert.ok(diffPrintFileVsRoster([shirt({ frontName: "", backName: "JAMISON" })], roster, none).mismatches.some((m) => m.kind === "unexpected_name"));
assert.equal(diffPrintFileVsRoster([shirt({ name: "", frontName: "", backPanelVisible: false })], roster, none).ok, false);

const extraRoster = [{ name: "", number: "11", size: "Youth Large" }];
const extraShirt = shirt({ name: "", frontName: "", number: "11", frontNumber: "11", size: "YL" });
assert.equal(diffPrintFileVsRoster([extraShirt], extraRoster, front).ok, true, "Blank-name Extra keeps number and size");
assert.ok(kinds([shirt({ number: "11", size: "YL" })], extraRoster).includes("unexpected_name"));
assert.equal(diffPrintFileVsRoster([blank], [{ name: "", number: "", size: "L" }], front).ok, true,
  "A completely unpersonalized Extra is still a counted jersey");

const duplicateNumberRoster = [
  { name: "KOWALDA", number: "11", size: "Youth Large" },
  { name: "", number: "11", size: "Youth Large" },
];
const namedDuplicate = shirt({ name: "KOWALDA", frontName: "KOWALDA", number: "11", size: "YL" });
assert.equal(diffPrintFileVsRoster([extraShirt, namedDuplicate], duplicateNumberRoster, front).ok, true);
assert.equal(diffPrintFileVsRoster([namedDuplicate, extraShirt], duplicateNumberRoster, front).ok, true);
assert.equal(diffPrintFileVsRoster([blank, blank], [roster[0], roster[0]], none).ok, true, "Repeated quantity counts separately");
assert.equal(diffPrintFileVsRoster([blank], [roster[0], roster[0]], none).ok, false, "Missing repeated quantity fails");
assert.equal(diffPrintFileVsRoster([blank, blank], roster, none).ok, false, "Extra repeated quantity fails");
assert.ok(kinds([shirt({ size: "M" })]).includes("wrong_size"));
assert.ok(kinds([shirt({ number: "7" })]).includes("wrong_number"));
assert.ok(kinds([shirt({ frontNumber: "7" })]).includes("wrong_number"));

const oldPrinted = [{ name: "JAMISON", number: "", size: "L" }];
const legacy = diffPrintFileVsRoster(oldPrinted, roster);
assert.equal(legacy.ok, true, "Existing store callers retain their old comparison");
assert.doesNotMatch(legacy.summary, /placement/);
const oldOrder = diffPrintFileVsRoster(oldPrinted, roster, { namePlacement: null });
assert.equal(oldOrder.ok, true, "Legacy team QA is not rewritten");
assert.match(oldOrder.summary, /manually confirm placement against the approved proof/);
assert.equal(buildPrintFileExtractionPrompt(), buildPrintFileExtractionPrompt({ namePlacement: null }), "Legacy extraction stays unchanged");
for (const namePlacement of ["front", "back", "none"] as const) {
  const prompt = buildPrintFileExtractionPrompt({ namePlacement });
  assert.match(prompt, /frontName \/ backName/);
  assert.match(prompt, /Never assume an unseen panel is blank/);
  assert.match(prompt, /do not discard blank Extras/);
  assert.doesNotMatch(prompt, /Read the BACK for the player name/);
}

const wholeRoute = readFileSync(new URL("../src/app/api/team-order/[token]/verify-print-file/route.ts", import.meta.url), "utf8");
const rowsRoute = readFileSync(new URL("../src/app/api/team-order/[token]/verify-rows/route.ts", import.meta.url), "utf8");
assert.match(wholeRoute, /savePrintFileVerification\(order\.id, printFileUrls, result, order\)/,
  "Whole-order QA carries the original settings into its atomic save guard");
assert.match(rowsRoute, /const selectedRowIds = selected\.map\(\(j\) => j\.id\)/);
assert.match(rowsRoute, /markJerseysVerified\(order\.id, selectedRowIds, printFileUrls\[0\], order\)/,
  "Selected-row QA guards settings and writes only IDs belonging to this order");
assert.match(rowsRoute, /verifiedRowIds: result\.ok \? selectedRowIds : \[\]/);
for (const route of [wholeRoute, rowsRoute]) {
  assert.match(route, /e instanceof NamePlacementChangeError/);
  assert.match(route, /status: 409/);
}

console.log("Print QA name-placement checks passed (pure fixtures; no external calls).");

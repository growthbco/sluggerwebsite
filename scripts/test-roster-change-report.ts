import assert from "node:assert/strict";
import { buildRosterChangeReport, rosterReportPreview } from "../src/lib/roster-change-report";

const rows: Parameters<typeof buildRosterChangeReport>[0] = [
  { id: "one", playerName: "ALVAREZ", playerNumber: "12", design: "Light Gray", sizes: { jersey: "Medium", fitted_hat: "S/M", shorts: "Large" }, notes: "Keep left sleeve logo", quantity: 2 },
  { id: "two", playerName: "BENNETT", playerNumber: "7", design: "Navy", size: "Youth Medium", notes: "", quantity: 1 },
  { id: "three", playerName: "CHEN", playerNumber: "9", design: "White", sizes: { cheer_uniform__top: "8", cheer_uniform__bottom: "10", socks: "Youth S/M" }, quantity: 4 },
];
const updates: Parameters<typeof buildRosterChangeReport>[1] = [
  { rowId: "one", patch: { sizes: { jersey: "Large", fitted_hat: "L/XL", shorts: "X-Large" }, playerName: "ALVAREZ JR", playerNumber: "21", design: "Charcoal", notes: "Use approved right sleeve logo", quantity: 3 } },
  { rowId: "two", patch: { size: "Youth Large", playerName: "BENNET", notes: "Add captain mark" } },
  { rowId: "three", patch: { sizes: { cheer_uniform__top: "10", cheer_uniform__bottom: "12", socks: "Youth L/XL" }, quantity: 2 } },
];
const before = JSON.stringify({ rows, updates });
const sections = buildRosterChangeReport(rows, updates);
assert.equal(JSON.stringify({ rows, updates }), before, "Formatting cannot alter rows or patches");
assert.equal(sections.filter((section) => section.startsWith("**Jersey**")).length, 1);
const jersey = sections.find((section) => section.startsWith("**Jersey**"))!;
assert.match(jersey, /ALVAREZ #12 · Design: Light Gray\n  Medium → Large/);
assert.match(jersey, /BENNETT #7 · Design: Navy\n  Youth Medium → Youth Large/);
const complete = sections.join("\n\n");
for (const expected of [
  "**Fitted Hat**", "S/M → L/XL", "**Shorts**", "Large → X-Large",
  "**Printed names / roster names**", "ALVAREZ → ALVAREZ JR", "BENNETT → BENNET",
  "**Numbers**", "12 → 21", "**Design assignments**", "Light Gray → Charcoal",
  "**Production notes**", "Keep left sleeve logo → Use approved right sleeve logo", "(blank) → Add captain mark",
  "**Piece quantities**", "2 → 3", "4 → 2", "**Cheer Uniform (Set) Top**", "**Cheer Uniform (Set) Skirt**", "**Socks**",
  "CHEN #9 · Design: White", "8 → 10", "10 → 12", "Youth S/M → Youth L/XL",
]) assert.ok(complete.includes(expected), `Missing complete correction: ${expected}`);
assert.equal(buildRosterChangeReport(rows, [{ rowId: "one", patch: { sizes: { jersey: "Medium" }, notes: "Keep left sleeve logo", quantity: 2 } }]).length, 0, "Unchanged values do not invent corrections");

const noName = buildRosterChangeReport([{ id: "blank", playerName: null, playerNumber: null, design: null, notes: null }], [{ rowId: "blank", patch: { playerName: "RIVERA", notes: "Print sponsor mark" } }]).join("\n");
assert.match(noName, /NO NAME · Design: \(blank\)/);
assert.match(noName, /\(blank\) → RIVERA/);
assert.match(noName, /\(blank\) → Print sponsor mark/);
assert.match(buildRosterChangeReport(rows, [{ rowId: "one", patch: { notes: "" } }]).join("\n"), /Keep left sleeve logo → \(blank\)/);

// The report must describe the same effective patch as updateRosterRow.
assert.deepEqual(buildRosterChangeReport(rows, [{ rowId: "one", patch: { size: "5X-Large" } }]), [], "Structured jersey size overrides an ignored legacy size patch");
const structured = buildRosterChangeReport(rows, [{ rowId: "one", patch: { size: "5X-Large", sizes: { jersey: "Small" } } }]).join("\n");
assert.match(structured, /Medium → Small/);
assert.ok(!structured.includes("5X-Large"));
assert.deepEqual(buildRosterChangeReport(rows, [{ rowId: "one", patch: { playerName: null, playerNumber: null, design: null, notes: null, size: null, quantity: null } }]), [], "Null patches preserve existing data");
assert.deepEqual(buildRosterChangeReport(rows, [{ rowId: "two", patch: { quantity: 0 } }]), [], "A quantity clamped back to one is unchanged");
assert.match(buildRosterChangeReport(rows, [{ rowId: "three", patch: { quantity: -3 } }]).join("\n"), /4 → 1/);
assert.throws(() => buildRosterChangeReport(rows, [{ rowId: "other-order-row", patch: { playerName: "Wrong target" } }]), /does not belong to this order/);
const replaced = buildRosterChangeReport(rows, [{ rowId: "one", patch: { replaceSizes: true, sizes: { fitted_hat: "L/XL" } } }]).join("\n");
assert.match(replaced, /Medium → \(blank\)/);
assert.match(replaced, /Large → \(blank\)/);
assert.match(replaced, /S\/M → L\/XL/);
assert.match(buildRosterChangeReport(rows, [{ rowId: "two", patch: { replaceSizes: true, sizes: { fitted_hat: "S/M" } } }]).join("\n"), /Youth Medium → \(blank\)/, "Replacing products clears a legacy jersey size");

const special = buildRosterChangeReport([{ id: "safe", playerName: "@here **NAME**", playerNumber: "1", design: "<@123> _Draft_", notes: "First\nSecond" }], [{ rowId: "safe", patch: { notes: "@everyone\r\nEND" } }]).join("\n");
assert.ok(!special.includes("@here"));
assert.ok(!special.includes("@everyone"));
assert.ok(special.includes("@\u200bhere \\*\\*NAME\\*\\*"));
assert.ok(special.includes("First ↵ Second → @\u200beveryone ↵ END"));

const longOld = `OLD-START ${"old-detail ".repeat(700)} OLD-END`;
const longNew = `NEW-START ${"new-detail ".repeat(700)} NEW-END`;
const longReport = buildRosterChangeReport([{ id: "long", playerName: "COMPLETE PLAYER", design: "Complete design", notes: longOld }], [{ rowId: "long", patch: { notes: longNew } }]);
assert.ok(longReport[0].includes(longOld));
assert.ok(longReport[0].includes(longNew));
assert.ok(longReport[0].endsWith("NEW-END"), "Full attachment text never slices long production values");
assert.match(rosterReportPreview(longReport, 2600), /attached complete change report/);
assert.ok(!rosterReportPreview(longReport, 2600).includes("OLD-START"), "Preview does not show a cut-off fragment of a large section");

const first = "**Jersey**\nWhole first section.";
const second = "**Shorts**\nWhole second section.";
assert.equal(rosterReportPreview([first], first.length), first, "An exact-fit first section needs no leading separator");
assert.equal(rosterReportPreview([first, second], first.length + 1), first, "A second section must fit with its whole separator and content");
assert.equal(rosterReportPreview([first, second], first.length + second.length + 2), `${first}\n\n${second}`);
assert.equal(rosterReportPreview([first, longReport[0], second], 100), first, "Preview retains whole leading sections in report order");

console.log("Passed roster-change report checks: mixed pieces, every player/design/old/new value, normalization, complete long values and whole-section previews.");

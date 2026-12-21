// Run locally with node --require tsx/cjs scripts/test-workspace-rosters.ts
import assert from "node:assert/strict";
import { spreadsheetRows } from "../src/lib/roster-spreadsheet";
import { sizeFieldsForItems } from "../src/lib/order-items";
import { approvedDesignOptions } from "../src/lib/approved-design-options";
import { rosterRowIssue } from "../src/lib/roster-validation";

async function run() {
  const parse = (csv: string) => spreadsheetRows(new File([csv], "team.csv"), sizeFieldsForItems(["jersey"]));
  const sheet = await parse("Size,Design,Quantity\nYM,White,12\nXL,Blue,2");
  assert.equal(sheet.rows.length, 14);
  assert.equal(sheet.rows[11].sizes.jersey, "Youth Medium");
  assert.equal(sheet.rows[12].design, "Blue");
  assert.notEqual(sheet.rows[0].sizes, sheet.rows[1].sizes);
  assert.match(sheet.warnings.join(" "), /expanded/);
  for (const qty of ["0", "-3", "1.5", "three", "999999999"]) {
    await assert.rejects(parse("Name,Size,Qty\nRyan,L," + qty));
  }
  await assert.rejects(parse("Name,Size,Jersey Size\nRyan,L,S"), /Multiple size/);
  await assert.rejects(parse("Name,Size,Qty,Quantity\nRyan,L,1,4"), /one quantity/);
  const proofs = approvedDesignOptions(["a", "b", "c", "d"], { a: "Red", b: " Red ", c: "Blue" });
  assert.deepEqual(proofs.map(p => p.label), ["Red", "Red (2)", "Blue", "Design 4"]);
  assert.equal(rosterRowIssue({ sizes: { jersey: "Small" }, design: "Red (2)" }, ["jersey"], "", proofs), null);
  assert.equal(rosterRowIssue({ size: "L" }, ["jersey"], "", []), null);
  assert.ok(rosterRowIssue({ sizes: { jersey: "Small" }, design: "Retired" }, ["jersey"], "", proofs));
  assert.ok(rosterRowIssue({ sizes: { jersey: "" } }, ["jersey"], "", []));
  assert.ok(rosterRowIssue({ sizes: { jersey: "invalid" } }, ["jersey"], "", []));
  assert.ok(rosterRowIssue({ sizes: { shorts: "Small" } }, ["jersey"], "", []));
  assert.ok(rosterRowIssue({ sizes: { cheer_uniform__top: "6" } }, ["cheer_uniform"], "", []));
  assert.equal(rosterRowIssue({ sizes: { jersey: "Adult XS" } }, ["jersey"], "Volleyball", []), null);
  assert.equal(rosterRowIssue({ sizes: { jersey: "Large", shorts: "Medium" } }, ["jersey","shorts"], "", [{label:"Jersey"}, {label:"Shorts"}]), null);
  console.log("PASS quantities, duplicate columns, canonical labels, roster size and design validation");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });

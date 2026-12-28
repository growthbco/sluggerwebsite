import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeFieldsForItems } from "../src/lib/order-items";
import { spreadsheetRows } from "../src/lib/roster-spreadsheet";
import { rosterRowIssue } from "../src/lib/roster-validation";

const read = (items: string[], csv: string) =>
  spreadsheetRows(new File([csv], "team.csv"), sizeFieldsForItems(items, "Baseball"));

for (const cut of ["knickers", "long_pants"]) {
  test(`${cut} accepts the only pants column for players and coaches`, async () => {
    const items = ["jersey", cut];
    const sheet = await read(items, "Name,Jersey Size,Pant Size\nLee,M,Y2XS\nCoaches,Jersey,Pants\nJo,XL,2XL");
    assert.deepEqual(sheet.rows[0].sizes, { jersey: "Medium", [cut]: "Youth XXS" });
    assert.deepEqual(sheet.coaches[0].sizes, { jersey: "X-Large", [cut]: "2X-Large" });
    const single = await read([cut], "Name,Pants\nLee,YXXS\nStaff,Pants Size\nJo,YXS");
    assert.equal(single.rows[0].sizes[cut], "Youth XXS");
    assert.equal(single.coaches[0].sizes[cut], "Youth XS");
  });

  test(`${cut} matches complete clothing labels and explicit youth sizes only`, async () => {
    const labels = ["XXS (3T–4T)", "XS (4–5)", "S (6–8)", "M (10–12)", "L (14–16)", "XL (18–20)",
      "Youth XXS (3T-4T)", "Youth 2XS", "YXS", "YS", "YM", "YL", "YXL", "S", "M", "L", "XL", "2XL"];
    const { rows } = await read([cut], "Name,Size\n" + labels.map((v) => "Lee," + v).join("\n"));
    assert.deepEqual(rows.map((r) => r.sizes[cut]), [
      "Youth XXS", "Youth XS", "Youth Small", "Youth Medium", "Youth Large", "Youth X-Large",
      "Youth XXS", "Youth XXS", "Youth XS", "Youth Small", "Youth Medium", "Youth Large", "Youth X-Large",
      "Small", "Medium", "Large", "X-Large", "2X-Large",
    ]);
    for (const row of rows) assert.equal(rosterRowIssue(row, [cut], "Baseball", []), null);
  });
}

test("separate cuts stay distinct when the coach columns change order", async () => {
  const items = ["jersey", "long_pants", "knickers"];
  const sheet = await read(items, "Name,Jersey Size,Open Bottom Pants Size,Knicker Size\nLee,S,3XL,YXXS\nCoaches,Knickers,Long Pants (open bottom),Jersey\nJo,M,5XL,XL");
  assert.deepEqual(sheet.rows[0].sizes, { jersey: "Small", long_pants: "3X-Large", knickers: "Youth XXS" });
  assert.deepEqual(sheet.coaches[0].sizes, { jersey: "X-Large", long_pants: "5X-Large", knickers: "Medium" });
  await assert.rejects(read(items, "Name,Jersey Size,Pants Size\nLee,M,L"), /Long Pants or Knickers/);
  await assert.rejects(read(items, "Name,Jersey Size,Long Pants Size\nLee,M,L\nStaff,Jersey,Pants\nJo,L,M"), /Long Pants or Knickers/);
});

test("mislabelled columns block import, and unsupported sizes stay visible for correction", async () => {
  await assert.rejects(read(["knickers"], "Name,Pant Size,Knicker Size\nLee,M,S"), /Multiple size/);
  await assert.rejects(read(["jersey", "knickers"], "Name,Jersey Size,Long Pants\nLee,L,M"), /selected items/);
  const items = ["jersey", "knickers"];
  const sheet = await read(items, "Name,Jersey Size,Knickers\nLee,Y2XS,3XL\nJo,S,XS (3T–4T)\nJill,M,XS");
  assert.equal(sheet.rows[0].sizes.jersey, "Y2XS");
  assert.deepEqual(sheet.rows.map((r) => r.sizes.knickers), ["3XL", "XS (3T–4T)", "XS"]);
  for (const row of sheet.rows) assert.ok(rosterRowIssue(row, items, "Baseball", []));
});

test("team store labels match the correct cut alongside knickers", async () => {
  const items = ["baseball_pants", "knickers"];
  for (const label of ["Baseball / Softball Pants", "Baseball Pants Size", "Long Pants"]) {
    const sheet = await read(items, "Name," + label + ",Knickers\nLee,Y2XS,YXS");
    assert.deepEqual(sheet.rows[0].sizes, { baseball_pants: "Youth XXS", knickers: "Youth XS" });
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SizeChartsFor } from "../src/components/size-charts";
import { APPAREL_SIZES, sizesFor } from "../src/lib/order-items";

const renderFor = (...items: string[]) =>
  renderToStaticMarkup(createElement(SizeChartsFor, { items }));

function readTables(html: string) {
  const tables = [...html.matchAll(/<table\b[^>]*>(.*?)<\/table>/g)].map(([, table]) =>
    [...table.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g)].map(([, tr]) =>
      [...tr.matchAll(/<t[dh]\b[^>]*>(.*?)<\/t[dh]>/g)].map(([, cell]) => cell).join("|")
    )
  );
  return tables;
}
const headers = "Size|Relaxed waist|Hip|Inseam";
test("knickers show clothing size equivalents and exact garment measurements", () => {
  const html = renderFor("knickers");
  const tables = readTables(html);
  assert.deepEqual(tables, [
    [headers, "XXS (3T–4T)|19.5|25|11.75", "XS (4–5)|21.5|27.5|15", "S (6–8)|23.5|29.5|17",
      "M (10–12)|26.5|32|19", "L (14–16)|29.5|36|21", "XL (18–20)|32|38|23"],
    [headers, "S|29.5|34.75|23", "M|33.5|39|23.5", "L|37.5|43|24", "XL|41.5|46.5|24.75", "2XL|45.5|50|25.5"],
  ]);
  assert.match(html, /Finished garment measurements in inches/);
  assert.doesNotMatch(renderFor("knickers"), /augusta|momentec|gamer|6849|694[01]|techspec|pdf|years old/i);
});

test("open-bottom pants share the fit and use separate proposed inseams", () => {
  const html = renderFor("long_pants");
  const [youth, adult] = readTables(html);
  assert.deepEqual(youth, [headers, "XXS (3T–4T)|19.5|25|20", "XS (4–5)|21.5|27.5|22.5",
    "S (6–8)|23.5|29.5|24", "M (10–12)|26.5|32|25.5", "L (14–16)|29.5|36|27", "XL (18–20)|32|38|28"]);
  assert.deepEqual(adult, [headers, "S|29.5|34.75|31", "M|33.5|39|32", "L|37.5|43|33",
    "XL|41.5|46.5|34", "2XL|45.5|50|35", "3XL|—|—|36"]);
  assert.match(html, /open bottom.*pending supplier confirmation/);
  assert.doesNotMatch(html, /knickers|augusta|alleson|momentec|gamer|605WLP|techspec|pdf/i);
  assert.equal(renderFor("baseball_pants"), html);
  assert.doesNotMatch(renderFor("knickers"), /pending supplier|open bottom|3XL/);
});

test("style-specific charts and order options stay separate", () => {
  assert.deepEqual(sizesFor("knickers"), [
    "Youth XXS", "Youth XS", "Youth Small", "Youth Medium", "Youth Large", "Youth X-Large",
    "Small", "Medium", "Large", "X-Large", "2X-Large",
  ]);
  assert.deepEqual(sizesFor("long_pants"), ["Youth XXS", "Youth XS", ...APPAREL_SIZES]);
  for (const key of ["shorts", "microfiber_pants", "pants"]) {
    assert.doesNotMatch(renderFor(key), /_ts.pdf|Inseam|Jerseys &amp; Shirts/);
  }
  const mixed = renderFor("jersey", "knickers", "long_pants", "knickers");
  assert.equal(mixed.match(/3T–4T/g)?.length, 2);
  assert.match(mixed, /Jerseys &amp; Shirts.*Knickers.*Long pants/);
  assert.equal(mixed.match(/Knickers/g)?.length, 1);
});

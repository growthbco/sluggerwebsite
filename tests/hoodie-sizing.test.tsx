import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HoodieCharts, JacketCharts, SizeChartsFor } from "../src/components/size-charts";

function rows(html: string) {
  return Array.from(html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g), row =>
    Array.from(row[1].matchAll(/<t[hd]\b[^>]*>(.*?)<\/t[hd]>/g), cell => cell[1]));
}

test("hoodie guides keep adult measurements and show youth width and length in inches", () => {
  const headers = ["Size", "Width", "Length"];
  const expected = [
    headers,
    ["S", "23", "29"], ["M", "24.5", "30"], ["L", "26", "32"], ["XL", "27.5", "33"],
    ["2XL", "29", "35"], ["3XL", "31.5", "36"], ["4XL", "33", "37"], ["5XL", "34", "38"],
    headers,
    ["YS", "18.5", "24"], ["YM", "19", "24.5"], ["YL", "19.5", "25"], ["YXL", "20", "25.5"],
  ];
  for (const view of [<HoodieCharts key="guide" />, <SizeChartsFor key="store" items={["hoodie", "lightweight_hoodie"]} />]) {
    const html = renderToStaticMarkup(view);
    assert.deepEqual(rows(html), expected);
    assert.match(html, /inches/);
    assert.match(html, />Adult<.*>Youth</);
  }
  assert.doesNotMatch(renderToStaticMarkup(<JacketCharts />), />YS</);
});

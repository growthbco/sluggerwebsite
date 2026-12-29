import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LinkedAnswer, type LinkedFaq } from "../src/components/linked-answer";
import { SERVICE_AREAS } from "../src/lib/service-areas";
import { SPORT_PAGES } from "../src/lib/sport-pages";

const render = (faq: LinkedFaq) => renderToStaticMarkup(createElement(LinkedAnswer, { faq }));
const plain = (text: string) => renderToStaticMarkup(createElement("p", null, text)).slice(3, -4);

test("Inline FAQ links preserve the plain answer, even with reordered or invalid phrases", () => {
  const a = "Sizes & fit before a design. Sizes & fit again.";
  const html = render({ q: "Where?", a, links: {
    design: "/design?sport=Pool%20%26%20Billiards",
    "Sizes & fit": "/size-guide",
    fit: "/overlap",
    before: "//other.example",
    again: "https://other.example",
    missing: "/missing",
  } });
  assert.equal(html.replace(/<[^>]+>/g, ""), plain(a));
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), [
    "/size-guide", "/design?sport=Pool%20%26%20Billiards",
  ]);
  assert.equal(render({ q: "Where?", a }), plain(a));
});

test("Sport and city FAQs keep visible answers in sync with search text and lead to a free design", () => {
  for (const page of [...SPORT_PAGES, ...SERVICE_AREAS]) {
    const questions = new Set<string>();
    const targets = new Set<string>();
    for (const f of page.faqs) {
      const label = page.slug + " / " + f.q;
      assert.ok(!questions.has(f.q) && f.q.trim() && f.a.trim(), label);
      questions.add(f.q);
      const html = render(f);
      assert.equal(html.replace(/<[^>]+>/g, ""), plain(f.a), label);
      const links = Object.entries(f.links ?? {});
      assert.ok(links.length, label);
      assert.equal((html.match(/<a /g) ?? []).length, links.length, label);
      for (const [phrase, href] of links) {
        assert.ok(html.includes(">" + plain(phrase) + "</a>"), label);
        const url = new URL(href, "https://sluggerathletics.com");
        assert.equal(url.origin, "https://sluggerathletics.com", label);
        if (url.pathname === "/design" && "sport" in page) {
          assert.equal(url.searchParams.get("sport"), page.sport, label);
        }
        targets.add(url.pathname);
      }
    }
    assert.ok(targets.has("/design") && targets.size >= 2, page.slug);
  }
});

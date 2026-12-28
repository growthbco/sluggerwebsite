import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { createElement, type ComponentProps } from "react";
import runtime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { DesignIntakeForm } from "../src/components/design-intake-form";
import * as samples from "../src/lib/sample-data";
import * as items from "../src/lib/order-items";
import * as pricing from "../src/lib/team-order-pricing";
import * as sports from "../src/lib/sport-pages";
import { loadModule } from "./load-module";

// Render the actual homepage and its category navigation. Leave out the
// database-backed gallery and unrelated widgets when running outside Next.
export function homepageHtml() {
  const blank = () => null;
  const sections = loadModule<typeof import("../src/components/home-sections")>("src/components/home-sections.tsx", {
    "./home-sections.module.css": {}, "@/lib/sample-data": samples,
    "@/components/home-extras": { SystemSection: blank, Reviews: blank, AboutBand: blank, FaqTeaser: blank },
    "@/components/lead-page-parts": { LeadPageLinks: blank },
    "@/components/recent-designs": { RecentDesigns: blank },
  });
  const home = loadModule<typeof import("../src/app/page")>("src/app/page.tsx", {
    "@/components/team-home.module.css": {},
    "@/components/home-sections": sections,
    "@/components/home-photos": { HomePhotos: blank }, "@/components/team-shop": { TeamShop: blank },
    "@/lib/sport-pages": sports, "@/lib/team-order-pricing": pricing, "@/lib/order-items": items,
  });
  return renderToStaticMarkup(createElement(home.default));
}

// The server renderer discards event handlers. Capture the form's handler
// before rendering so the test exercises the real request without a browser.
// Node restores both the JSX factories and fetch at the end of the test.
export function seasonalRequests(t: TestContext) {
  type Form = { onSubmit?: (event: { preventDefault(): void }) => void };
  let form: Form = {};
  for (const factory of ["jsx", "jsxs"] as const) {
    const original: typeof runtime.jsx = runtime[factory];
    t.mock.method(runtime, factory, (type: React.ElementType, props: unknown, key?: React.Key) => {
      if (type === "form") form = props as Form;
      return original(type, props, key);
    });
  }
  const requests: { url: string; method?: string; body: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, method: init.method, body: String(init.body) });
    return Response.json({ ok: false, error: "Intercepted by test" }, { status: 400 });
  });
  return (props: ComponentProps<typeof DesignIntakeForm>) => {
    form = {};
    const html = renderToStaticMarkup(createElement(DesignIntakeForm, props));
    assert.ok(form.onSubmit, "No design request form was rendered");
    const before = requests.length;
    form.onSubmit({ preventDefault() {} });
    assert.equal(requests.length, before + 1);
    const request = requests[before];
    assert.equal(request.url, "/api/design-request/create");
    assert.equal(request.method, "POST");
    return { html, body: JSON.parse(request.body) };
  };
}

import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { test } from "node:test";
import { NextRequest } from "next/server";
import * as handoff from "../src/lib/ai-concept-handoff";
import * as branding from "../src/lib/branding-choice";
import * as profile from "../src/lib/business-profile";
import * as pricing from "../src/lib/garment-price-guard";
import * as proof from "../src/lib/slugger-proof";
import { loadModule } from "./load-module";

test("AI intake saves first-touch attribution and falls back to the lab visitor without trusting form data", async t => {
  const previous = process.env.DESIGN_LAB_PUBLIC;
  process.env.DESIGN_LAB_PUBLIC = "true";
  t.after(() => {
    if (previous === undefined) delete process.env.DESIGN_LAB_PUBLIC;
    else process.env.DESIGN_LAB_PUBLIC = previous;
  });
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Offline only"); });
  t.mock.method(console, "log", () => {}); // Suppress simulated asset uploads.
  const pending: Promise<unknown>[] = [];
  const inserted: { source: string | null; status: string }[] = [];
  const table = { reference: "reference", id: "id", aiDesignState: "state" };
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    update: () => ({ set: () => ({ where: async () => [] }) }),
    insert: (target: unknown) => {
      assert.equal(target, table);
      return { values: (row: typeof inserted[number]) => {
        inserted.push({ source: row.source, status: row.status });
        return { returning: async () => [{ ...row, id: "fixture" }] };
      } };
    },
  };

  // Next's cookies() sees the browser request even when the in-process
  // handoff constructs a second Request with only a JSON content type.
  const browser = new AsyncLocalStorage<NextRequest>();
  const attribution = loadModule("src/lib/attribution.ts", {
    "next/headers": { cookies: async () => browser.getStore()!.cookies },
    "./business-profile": profile,
  });
  const lookups: [string, string?][] = [];
  const savedLabSource = async (email: string, phone?: string) => {
    lookups.push([email, phone]);
    return "chatgpt.com → /custom-jersey-maker";
  };
  const deps = {
    "next/server": { NextResponse: Response },
    "@/db": { dbEnabled: () => true, getDb: () => db },
    "@/db/schema": { designRequests: table, teamOrders: {} },
    "@/lib/design-lab": { decryptCleanUrl: () => null, savedLabSource },
    "@/lib/ai-concept-handoff": handoff,
    "@/lib/branding-choice": branding,
    "@/lib/garment-price-guard": pricing,
  };
  const designs = loadModule("src/lib/design-requests.ts", {
    "@/lib/artwork-review": loadModule("src/lib/artwork-review.ts", {}),
    ...deps,
    "@/lib/approved-design-options": {},
    "@/lib/proof-follow-up-policy": {},
    "@/lib/design-revision-limits": {},
    "@/lib/design-revision-locks": {},
  });
  type Handler = { POST: (req: Request) => Promise<Response> };
  const create = loadModule<Handler>("src/app/api/design-request/create/route.ts", {
    ...deps,
    "@/lib/attribution": attribution,
    "@/lib/design-requests": designs,
    "@/lib/referral-cookie": { refCodeFromCookie: async () => null },
    "@/lib/discord": { postDesignRequestToDiscord: async () => ({}) },
    "@/lib/email": { emailDesignRequestToDesigner: async () => true, emailDesignRequestConfirmation: async () => true },
  });
  const submit = loadModule<Handler>("src/app/api/design-lab/submit/route.ts", {
    ...deps,
    "@/app/api/design-request/create/route": { POST: (req: Request) => {
      assert.equal(req.headers.get("cookie"), null);
      return create.POST(req);
    } },
    "@/lib/admin-auth": { isAdmin: async () => false },
    "@/lib/product-mockups": { PRODUCTS: [{ id: "jersey" }] },
    "@/lib/slugger-proof": proof,
    "@/lib/jersey-image": {},
    "@/lib/design-lab-assets": { SHEET_LABELS: {}, SHEET_PROMPTS: {}, extractAsset: async () => "YQ==" },
    "@vercel/blob": { put: async () => ({ url: "https://assets.example.test/mockup.png" }) },
    "@vercel/functions": { waitUntil: (job: Promise<unknown>) => pending.push(job) },
  });

  const first = encodeURIComponent(JSON.stringify({ r: "www.google.com", l: "/custom-baseball-uniforms" }));
  const email = "coach@example.test";
  const phone = "2025550118";
  for (const cookie of [`sa_lab=fixture; slugger_attr=${first}`, "sa_lab=fixture"]) {
    const request = new NextRequest("https://example.test/api/design-lab/submit", {
      method: "POST", headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        teamName: "Comets", contactName: "Coach", contactEmail: email, contactPhone: phone,
        sport: "baseball", product: "jersey", style: "Full Button", concept: "data:image/png;base64,YQ==",
        decision: "changes", changeNotes: "Make the cuffs gold.", source: "spoofed",
      }),
    });
    const response = await browser.run(request, () => submit.POST(request));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  }
  await Promise.all(pending);
  // A direct form POST cannot claim an arbitrary source or borrow a lab visit.
  const direct = new NextRequest("https://example.test/api/design-request/create", {
    method: "POST", headers: { cookie: "sa_lab=fixture", "Content-Type": "application/json" },
    body: JSON.stringify({
      teamName: "Comets", contactName: "Coach", contactEmail: email, contactPhone: phone,
      productTypes: ["Jersey / Shirt"], jerseyStyle: "Full Button", sport: "baseball",
      vision: "Gold cuffs", source: "spoofed",
    }),
  });
  assert.equal((await browser.run(direct, () => create.POST(direct))).status, 200);
  assert.deepEqual(inserted, [
    { source: "AI Design Lab · Google → /custom-baseball-uniforms", status: "changes_requested" },
    { source: "AI Design Lab · chatgpt.com → /custom-jersey-maker", status: "changes_requested" },
    { source: null, status: "submitted" },
  ]);
  assert.deepEqual(lookups, [[email, phone]]);
  assert.equal(network.mock.callCount(), 0);
});

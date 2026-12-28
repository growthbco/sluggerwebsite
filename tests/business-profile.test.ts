import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "./load-module";
import * as profile from "../src/lib/business-profile";
import { designSource, profileSubmissions } from "../src/lib/business-profile";

const url = "?utm_source=google&utm_medium=organic&utm_campaign=google_business_profile";
const first = "Google (organic / google_business_profile) → homepage";

test("the profile link survives navigation and a later campaign clears only the return flag", async () => {
  const jar = new Map<string, string>();
  const location = { hostname: "sluggerathletics.com", pathname: "/", search: url };
  const doc = {
    get cookie() { return Array.from(jar, pair => pair.join("=")).join("; "); },
    set cookie(value: string) {
      const [entry] = value.split(";");
      const [key, content] = entry.split("=");
      if (!content) jar.delete(key);
      else jar.set(key, content);
    },
  };
  const capture = loadModule<typeof import("../src/components/attribution-capture")>("src/components/attribution-capture.tsx", {
    react: { useEffect: (action: () => void) => action() },
    "@/lib/business-profile": profile,
  }).AttributionCapture;
  const { designAttributionFromCookie: read } = loadModule<typeof import("../src/lib/attribution")>("src/lib/attribution.ts", {
    "next/headers": { cookies: async () => ({ get: (name: string) => ({ value: jar.get(name) }) }) },
    "./business-profile": profile,
  });
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = ["window", "document"].map(k => [k, Object.getOwnPropertyDescriptor(globals, k)] as const);
  try {
    Object.assign(globals, { window: { location }, document: doc });
    capture();
    location.pathname = "/design";
    location.search = "";
    capture();
    assert.equal(await read(false), first);
    assert.equal(await read(true), "AI Design Lab · " + first);
    jar.clear();
    location.pathname = "/";
    location.search = url + "&utm_source=other";
    capture();
    assert.notEqual(await read(false), first);
    jar.clear();
    location.search = "?utm_source=instagram";
    capture();
    const initial = jar.get("slugger_attr");
    location.search = url;
    capture();
    assert.equal(jar.get("slugger_attr"), initial);
    assert.equal(await read(false), "Google Business Profile · first visit via Instagram → homepage");
    location.search = "?utm_source=bing";
    capture();
    assert.equal(await read(false), "Instagram → homepage");
  } finally {
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globals, key, descriptor);
      else delete globals[key];
    }
  }
});

test("profile counts use submitted designs once each, including AI and archived requests but excluding staff leads", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  const saved = { source: designSource(first, false, false), designFeeWaivedReason: "no_fee", createdAt: now };
  const ai = { ...saved, source: designSource(first, true, true), designFeeWaivedReason: "returning_customer",
    createdAt: new Date("2026-11-30T12:00:00Z"), archivedAt: now };
  const old = { ...saved, source: designSource("Instagram", true, true), createdAt: new Date("2026-11-30T11:59:59Z") };
  const { matches, last28 } = profileSubmissions([saved, ai, old,
    { ...ai, designFeeWaivedReason: "design_lab_lead" },
    { ...saved, source: null }, { ...saved, source: "Google → homepage" },
    { ...saved, source: first + "-extra" }, { ...saved, source: "AI Design Lab" },
  ], now);
  assert.deepEqual(matches, [saved, ai, old]);
  assert.equal(last28, 2);
  assert.equal(profileSubmissions([], now).last28, 0);
});

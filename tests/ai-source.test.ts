import assert from "node:assert/strict";
import { test } from "node:test";
import * as profile from "../src/lib/business-profile";
import { loadModule } from "./load-module";

function setup() {
  const jar = new Map<string, string>();
  const headers = { cookies: async () => ({ get: (key: string) => ({ value: jar.get(key) }) }) };
  const attribution = loadModule<typeof import("../src/lib/attribution")>("src/lib/attribution.ts", {
    "next/headers": headers,
    "./business-profile": profile,
  });
  const key = "692dc0e7-ecfa-4485-965a-86f7f5597247";
  const row = {
    createdAt: new Date(Date.now() - 5000),
    source: "Google → /custom-jersey-maker",
    phone: "+1 (202) 555-0118",
    email: "coach@example.test",
  };
  const queries: string[] = [];
  const lab = loadModule<typeof import("../src/lib/design-lab")>("src/lib/design-lab.ts", {
    "next/headers": headers, "@/lib/attribution": attribution,
    "@/db/schema": { designLabVisitors: { visitorKey: "visitor_key" } },
    "drizzle-orm": { eq: (column: string, value: string) => ({ column, value }) },
    "@/db": {
      dbEnabled: () => true,
      getDb: () => ({
        select: () => ({ from: () => ({
          where: ({ column, value }: { column: string; value: string }) => ({
            limit: async () => {
              assert.equal(column, "visitor_key");
              queries.push(value);
              return value === key ? [row] : [];
            },
          }),
        }) }),
      }),
    },
  });
  return { jar, key, row, queries, saved: lab.savedLabSource, read: attribution.designAttributionFromCookie };
}

test("AI source uses only a recent matching visitor and protects private paths", async () => {
  const { jar, key, row, queries, saved } = setup();
  const get = () => saved("COACH@example.test ", "2025550118");
  assert.equal(await get(), null);
  jar.set("sa_lab", "bad-key");
  assert.equal(await get(), null);
  assert.equal(queries.length, 0);
  jar.set("sa_lab", key);
  assert.equal(await get(), row.source);
  assert.deepEqual(queries, [key]);
  assert.equal(await saved("elsewhere@example.test"), null);
  assert.equal(await saved(row.email, "2025550117"), null);
  row.email = "";
  row.phone = "";
  row.source = "chatgpt.com → /design/manage/private-token";
  assert.equal(await get(), "chatgpt.com");
  row.source = "Google (organic / google_business_profile) → homepage";
  assert.equal(await get(), row.source);
  row.createdAt = new Date(Date.now() - 90 * 86_400_000);
  assert.equal(await get(), null);
});

test("AI source keeps first visit and profile attribution and survives unavailable tracking", async () => {
  const { jar, key, queries, saved, read } = setup();
  const lookup = () => saved("coach@example.test");
  jar.set("sa_lab", key);
  jar.set("slugger_attr", JSON.stringify({ l: "/" }));
  assert.equal(await read(true, lookup), "AI Design Lab · Direct → homepage");
  jar.set("slugger_attr", JSON.stringify({ s: "email", c: "15% off", l: "/" }));
  assert.equal(await read(true, lookup), "AI Design Lab · email (15% off) → homepage");
  jar.set("slugger_attr", "invalid");
  assert.equal(await read(false, lookup), null);
  assert.equal(queries.length, 0);
  assert.equal(await read(true, lookup), "AI Design Lab · Google → /custom-jersey-maker");
  jar.set("slugger_gbp", "1");
  assert.equal(await read(true, lookup), "AI Design Lab · Google Business Profile · first visit via Google → /custom-jersey-maker");
  jar.clear();
  assert.equal(await read(true, async () => { throw new Error("lookup failed"); }), "AI Design Lab");
});
